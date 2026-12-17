<?php

namespace App\Services\Finance\Integration;

use App\Enums\FinancialPostingType;
use App\Enums\JournalSourceDomain;
use App\Exceptions\ApiException;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialMovement;
use App\Models\FinancialTransfer;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * V8.3 §2 — Treasury ledger. Owns the write path for income/expense movements
 * and internal transfers, and the ONLY layer that enqueues their double-entry
 * postings via the FinancialPostingCoordinator. Nothing else in the app writes
 * financial effects on FinancialMovement / FinancialTransfer rows.
 *
 * Idempotency is guaranteed by the (source_domain, source_event_id) unique on
 * the outbox. Voiding a movement books a compensating entry, never deletes the
 * original row.
 */
final class TreasuryLedger
{
    public function __construct(
        private readonly FinancialPostingCoordinator $coordinator,
    ) {}

    /**
     * Book an income or expense movement + enqueue the paired posting.
     */
    public function recordMovement(
        FinancialAccount $account,
        FinancialCategory $category,
        string $direction, // income | expense
        int $amountMinor,
        string $occurredAt, // Y-m-d
        ?User $actor = null,
        array $data = [],
    ): FinancialMovement {
        if (! in_array($direction, ['income', 'expense'], true)) {
            throw new ApiException(422, 'TREASURY_DIRECTION_INVALID', 'Movement direction must be income or expense.');
        }
        if ($amountMinor <= 0) {
            throw new ApiException(422, 'TREASURY_AMOUNT_INVALID', 'Movement amount must be positive.');
        }
        if ((int) $category->ledger_account_id <= 0) {
            throw new ApiException(503, 'TREASURY_CATEGORY_UNMAPPED', 'This category has no chart-of-accounts mapping.');
        }
        if (! $category->is_active || $category->kind->value !== $direction) {
            throw new ApiException(422, 'TREASURY_CATEGORY_MISMATCH', 'Category kind does not match movement direction.');
        }
        if ((int) $account->ledger_account_id <= 0) {
            throw new ApiException(503, 'TREASURY_ACCOUNT_UNMAPPED', 'Settlement account has no chart-of-accounts mapping.');
        }

        $idempotencyKey = $data['idempotency_key'] ?? null;
        if (is_string($idempotencyKey) && $idempotencyKey !== '') {
            $existing = FinancialMovement::query()->where('idempotency_key', $idempotencyKey)->first();
            if ($existing !== null) {
                return $existing;
            }
        }

        return DB::transaction(function () use ($account, $category, $direction, $amountMinor, $occurredAt, $actor, $data, $idempotencyKey): FinancialMovement {
            /** @var FinancialMovement $movement */
            $movement = FinancialMovement::create([
                'movement_number' => $this->nextMovementNumber(),
                'direction' => $direction,
                'category_id' => $category->id,
                'financial_account_id' => $account->id,
                'amount_minor' => $amountMinor,
                'currency' => $data['currency'] ?? $account->currency ?? 'AMD',
                'occurred_at' => $occurredAt,
                'counterparty' => $data['counterparty'] ?? null,
                'notes' => $data['notes'] ?? null,
                'attachment_ref' => $data['attachment_ref'] ?? null,
                'status' => 'recorded',
                'recorded_by' => $actor?->id,
                'idempotency_key' => (is_string($idempotencyKey) && $idempotencyKey !== '') ? $idempotencyKey : (string) Str::uuid(),
            ]);

            $this->coordinator->enqueue(
                sourceDomain: $direction === 'income' ? JournalSourceDomain::Cash : JournalSourceDomain::Expense,
                postingType: $direction === 'income' ? FinancialPostingType::IncomeRecorded : FinancialPostingType::ExpenseRecorded,
                sourceEventId: "mov:{$movement->id}:{$direction}",
                payload: [
                    'amount_minor' => $amountMinor,
                    'category_ledger_id' => (int) $category->ledger_account_id,
                    'settlement_ledger_id' => (int) $account->ledger_account_id,
                    'currency' => (string) $movement->currency,
                    'movement_id' => $movement->id,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'financial_movement',
                sourceRecordId: (string) $movement->id,
                actor: $actor,
            );

            return $movement;
        });
    }

    /**
     * Void a previously recorded movement. Books a compensating (reversed) entry;
     * never deletes the original row.
     */
    public function voidMovement(FinancialMovement $movement, User $actor, string $reason): FinancialMovement
    {
        if ($movement->isVoided()) {
            return $movement;
        }

        return DB::transaction(function () use ($movement, $actor, $reason): FinancialMovement {
            $movement->refresh(['category', 'account']);
            $category = $movement->category;
            $account = $movement->account;
            if ($category === null || $account === null) {
                throw new ApiException(503, 'TREASURY_REFERENCE_MISSING', 'Cannot void a movement whose category or account no longer exists.');
            }

            $reverseType = $movement->direction === 'income'
                ? FinancialPostingType::ExpenseRecorded
                : FinancialPostingType::IncomeRecorded;

            $movement->update([
                'status' => 'voided',
                'voided_by' => $actor->id,
                'voided_at' => now(),
                'notes' => trim(((string) $movement->notes)."\n[voided] ".$reason),
                'version' => $movement->version + 1,
            ]);

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::Adjustment,
                postingType: $reverseType,
                sourceEventId: "mov:{$movement->id}:void",
                payload: [
                    'amount_minor' => (int) $movement->amount_minor,
                    'category_ledger_id' => (int) $category->ledger_account_id,
                    'settlement_ledger_id' => (int) $account->ledger_account_id,
                    'currency' => (string) $movement->currency,
                    'movement_id' => $movement->id,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'financial_movement',
                sourceRecordId: (string) $movement->id,
                actor: $actor,
            );

            return $movement->refresh();
        });
    }

    /**
     * Post an internal transfer between two FinancialAccounts. Only `posted`
     * transfers emit a journal entry.
     */
    public function postTransfer(FinancialTransfer $transfer, User $actor): FinancialTransfer
    {
        if ($transfer->status === 'posted') {
            return $transfer;
        }
        if ($transfer->status === 'cancelled') {
            throw new ApiException(422, 'TRANSFER_CANCELLED', 'A cancelled transfer cannot be posted.');
        }
        if ((int) $transfer->from_account_id === (int) $transfer->to_account_id) {
            throw new ApiException(422, 'TRANSFER_SAME_ACCOUNT', 'Source and destination accounts must differ.');
        }

        $transfer->refresh(['fromAccount', 'toAccount']);
        $from = $transfer->fromAccount;
        $to = $transfer->toAccount;
        if ($from === null || $to === null || (int) $from->ledger_account_id <= 0 || (int) $to->ledger_account_id <= 0) {
            throw new ApiException(503, 'TREASURY_ACCOUNT_UNMAPPED', 'Both transfer accounts must be mapped to a postable ledger.');
        }

        return DB::transaction(function () use ($transfer, $from, $to, $actor): FinancialTransfer {
            $transfer->update([
                'status' => 'posted',
                'posted_by' => $actor->id,
                'posted_at' => now(),
                'version' => $transfer->version + 1,
            ]);

            $this->coordinator->enqueue(
                sourceDomain: JournalSourceDomain::Transfer,
                postingType: FinancialPostingType::InternalTransferExecuted,
                sourceEventId: "xfer:{$transfer->id}:posted",
                payload: [
                    'amount_minor' => (int) $transfer->amount_minor,
                    'from_ledger_id' => (int) $from->ledger_account_id,
                    'to_ledger_id' => (int) $to->ledger_account_id,
                    'currency' => (string) $transfer->currency,
                    'transfer_id' => $transfer->id,
                    'posted_at' => now()->toIso8601String(),
                ],
                sourceRecordType: 'financial_transfer',
                sourceRecordId: (string) $transfer->id,
                actor: $actor,
            );

            return $transfer->refresh();
        });
    }

    private function nextMovementNumber(): string
    {
        $prefix = 'MOV-'.now()->format('Ymd');
        $count = FinancialMovement::query()->where('movement_number', 'like', $prefix.'%')->count();

        return $prefix.'-'.str_pad((string) ($count + 1), 5, '0', STR_PAD_LEFT);
    }
}
