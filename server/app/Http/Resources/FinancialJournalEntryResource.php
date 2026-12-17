<?php

namespace App\Http\Resources;

use App\Models\FinancialJournalEntry;
use App\Models\FinancialJournalLine;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Double-entry journal projection (Backend V8 §09 / §61). Read-only in spirit —
 * posted entries are immutable, so there is no edit affordance; a correction is a
 * new mirrored {@see self}. Lines always render so a viewer sees the full balanced
 * picture, never a half-truth. Amounts are exact integer minor units (§5).
 *
 * @mixin FinancialJournalEntry
 */
final class FinancialJournalEntryResource extends JsonResource
{
    public function __construct(
        FinancialJournalEntry $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var FinancialJournalEntry $e */
        $e = $this->resource;

        $lines = $e->relationLoaded('lines') ? $e->lines : $e->lines()->with('account')->get();

        $row = [
            'id' => (string) $e->id,
            'uuid' => $e->uuid,
            'entryNumber' => $e->entry_number,
            'description' => $e->description,
            'currency' => $e->currency,
            'postedAt' => $e->posted_at?->toIso8601String(),
            'periodId' => $e->financial_period_id !== null ? (string) $e->financial_period_id : null,
            'sourceDomain' => $e->source_domain?->value,
            'sourceDomainLabel' => $e->source_domain?->label(),
            'sourceRecordType' => $e->source_record_type,
            'sourceRecordId' => $e->source_record_id,
            'totalDebitMinor' => (int) $e->total_debit_minor,
            'totalCreditMinor' => (int) $e->total_credit_minor,
            'status' => $e->status?->value,
            'statusLabel' => $e->status?->label(),
            'isBalanced' => $e->isBalanced(),
            'version' => (int) $e->version,
            'lines' => $lines->map(fn (FinancialJournalLine $l) => [
                'id' => (string) $l->id,
                'accountId' => (string) $l->account_id,
                'accountCode' => $l->account?->code,
                'direction' => $l->direction?->value,
                'directionLabel' => $l->direction?->label(),
                'amountMinor' => (int) $l->amount_minor,
                'currency' => $l->currency,
                'financialAccountId' => $l->financial_account_id !== null ? (string) $l->financial_account_id : null,
                'memo' => $l->memo,
            ])->values()->all(),
        ];

        if ($this->detail) {
            $row['reversalOfEntryId'] = $e->reversal_of_entry_id !== null ? (string) $e->reversal_of_entry_id : null;
            $row['actorId'] = $e->actor_id !== null ? (string) $e->actor_id : null;
            $row['createdAt'] = $e->created_at?->toIso8601String();
        }

        return $row;
    }
}
