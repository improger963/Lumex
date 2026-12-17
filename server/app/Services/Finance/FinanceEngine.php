<?php

namespace App\Services\Finance;

use App\Enums\AuditEvent;
use App\Enums\FinancialPeriodStatus;
use App\Enums\JournalEntryStatus;
use App\Enums\JournalSourceDomain;
use App\Enums\PostingDirection;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Models\ChartOfAccount;
use App\Models\FinancialJournal;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialJournalLine;
use App\Models\FinancialPeriod;
use App\Models\FinancialPostingReference;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * V8 Finance §06 — THE authoritative FinanceEngine.
 *
 * One centralized choke point for every financial posting. It records the
 * financial CONSEQUENCES of domain operations; it never re-implements
 * PaymentEngine, InventoryEngine, PricingEngine or RefundEngine (§06). The
 * engine's invariants are absolute:
 *
 *   §09  balanced double-entry — total debit must equal total credit, both > 0
 *   §10  durable idempotency — a repeated source event never double-posts
 *   §34  period enforcement — no posting into a missing or closed period
 *   §08  posting eligibility — only active, postable accounts may be touched
 *   §09  immutability — posted entries/lines can never be rewritten; corrections
 *        go through a compensating reversal + replacement (§32)
 *
 * Exact integer minor-unit money throughout; no float, no rounding shortcuts.
 * No external network calls happen inside the write transaction (§60).
 */
class FinanceEngine
{
    public const DEFAULT_JOURNAL = 'general';

    /**
     * Post a balanced double-entry journal entry. Idempotent on
     * (source_domain, source_event_id): a replay returns the original entry with
     * `replayed: true` and writes nothing new (§10 / §60).
     *
     * @return array{entry: FinancialJournalEntry, replayed: bool}
     */
    public function post(JournalPosting $posting, ?User $actor = null): array
    {
        return $this->persist($posting, $actor, reversalOf: null);
    }

    /**
     * Compute the balanced totals WITHOUT writing anything — the §59 dry-run /
     * historical-backfill preview. Runs every validation the write path does so a
     * previewed posting that validates will post identically.
     *
     * @return array{balanced: bool, total_debit_minor: int, total_credit_minor: int, currency: string}
     */
    public function preview(JournalPosting $posting): array
    {
        [$debit, $credit] = $this->computeTotals($posting);
        $this->assertAccountsPostable($posting);
        $this->resolveOpenPeriod($posting->effectivePostedAt());

        return [
            'balanced' => $debit === $credit && $debit > 0,
            'total_debit_minor' => $debit,
            'total_credit_minor' => $credit,
            'currency' => $posting->currency,
        ];
    }

    /**
     * Reverse a posted entry through a balanced compensating entry and flag the
     * original `reversed` (§09 / §32). The reversal is itself idempotent — keyed
     * on a deterministic source-event token derived from the original.
     *
     * @return array{entry: FinancialJournalEntry, replayed: bool}
     */
    public function reverse(FinancialJournalEntry $entry, ?User $actor = null, string $reason = ''): array
    {
        if ($entry->status === JournalEntryStatus::Reversed) {
            return ['entry' => $entry, 'replayed' => true];
        }

        if ($entry->status !== JournalEntryStatus::Posted) {
            throw new ApiException(409, 'CONFLICT', 'Only a posted journal entry can be reversed.');
        }

        $mirrored = $entry->lines
            ->map(fn (FinancialJournalLine $line) => new JournalLineDraft(
                (int) $line->account_id,
                $line->direction->opposite(),
                (int) $line->amount_minor,
                $line->financial_account_id !== null ? (int) $line->financial_account_id : null,
                $reason !== '' ? $reason : null,
            ))
            ->all();

        $reversal = (new JournalPosting(
            sourceDomain: $entry->source_domain ?? JournalSourceDomain::Adjustment,
            sourceEventId: 'reversal:'.$entry->source_event_id,
            currency: $entry->currency,
            postedAt: Carbon::now(),
            sourceRecordType: $entry->source_record_type,
            sourceRecordId: $entry->source_record_id,
            description: 'Reversal of '.$entry->entry_number.($reason !== '' ? ' — '.$reason : ''),
        ))->lines($mirrored);

        return DB::transaction(function () use ($reversal, $entry, $actor, $reason) {
            $result = $this->persist($reversal, $actor, reversalOf: $entry->id, skipAudit: true);

            // Flag the original as reversed — the only lifecycle change allowed on
            // a posted entry (see FinancialJournalEntry::booted()).
            if ($entry->status !== JournalEntryStatus::Reversed) {
                $entry->update(['status' => JournalEntryStatus::Reversed]);
            }

            event(new FinanceEvent(
                audit: AuditEvent::JournalEntryReversed,
                broadcastType: 'finance.journal.reversed',
                entityIds: [(string) $entry->id, (string) $result['entry']->id],
                actor: $actor,
                targetId: (string) $result['entry']->id,
                hint: ['reversed_entry' => $entry->entry_number, 'reason_present' => $reason !== ''],
                auditMeta: ['reversed_entry_number' => $entry->entry_number],
            ));

            return $result;
        });
    }

    /**
     * @param  int|null  $reversalOf  when set, links the new entry to the reversed one
     * @return array{entry: FinancialJournalEntry, replayed: bool}
     */
    private function persist(JournalPosting $posting, ?User $actor, ?int $reversalOf, bool $skipAudit = false): array
    {
        [$debit, $credit] = $this->computeTotals($posting);

        if ($posting->allLines() === []) {
            throw new ApiException(422, 'JOURNAL_NO_LINES', 'A journal entry must contain at least one line.');
        }

        if ($debit !== $credit || $debit <= 0) {
            throw new ApiException(409, 'JOURNAL_UNBALANCED', 'Journal entry debits must equal credits.', [
                'total_debit_minor' => $debit,
                'total_credit_minor' => $credit,
            ]);
        }

        $this->assertAccountsPostable($posting);

        return DB::transaction(function () use ($posting, $actor, $reversalOf, $debit, $credit, $skipAudit) {
            // Fast idempotency read — return the original receipt on replay (§10).
            $existing = FinancialPostingReference::query()
                ->where('source_domain', $posting->sourceDomain->value)
                ->where('source_event_id', $posting->sourceEventId)
                ->first();

            if ($existing !== null) {
                return ['entry' => $existing->entry, 'replayed' => true];
            }

            $period = $this->resolveOpenPeriod($posting->effectivePostedAt());
            $journal = $this->defaultJournal();

            try {
                $entry = FinancialJournalEntry::create([
                    'journal_id' => $journal->id,
                    'entry_number' => DocumentNumbers::next('JE', 'financial_journal_entries', 'entry_number', 'Ymd'),
                    'description' => $posting->description,
                    'currency' => $posting->currency,
                    'posted_at' => $posting->effectivePostedAt(),
                    'financial_period_id' => $period?->id,
                    'source_domain' => $posting->sourceDomain->value,
                    'source_record_type' => $posting->sourceRecordType,
                    'source_record_id' => $posting->sourceRecordId,
                    'source_event_id' => $posting->sourceEventId,
                    'total_debit_minor' => $debit,
                    'total_credit_minor' => $credit,
                    'status' => JournalEntryStatus::Posted->value,
                    'reversal_of_entry_id' => $reversalOf,
                    'actor_id' => $actor?->id,
                ]);
            } catch (QueryException $e) {
                // Unique (source_domain, source_event_id) collision under concurrency:
                // the losing writer returns the winner's receipt instead of re-posting.
                if ($this->isDuplicate($e)) {
                    $ref = FinancialPostingReference::query()
                        ->where('source_domain', $posting->sourceDomain->value)
                        ->where('source_event_id', $posting->sourceEventId)
                        ->first();
                    if ($ref !== null) {
                        return ['entry' => $ref->entry, 'replayed' => true];
                    }
                }
                throw $e;
            }

            foreach ($posting->allLines() as $line) {
                FinancialJournalLine::create([
                    'journal_entry_id' => $entry->id,
                    'account_id' => $line->accountId,
                    'financial_account_id' => $line->financialAccountId,
                    'direction' => $line->direction->value,
                    'amount_minor' => $line->amountMinor,
                    'currency' => $posting->currency,
                    'memo' => $line->memo,
                ]);
            }

            // The durable idempotency receipt — same transaction as its effects (§60).
            FinancialPostingReference::create([
                'source_domain' => $posting->sourceDomain->value,
                'source_event_id' => $posting->sourceEventId,
                'journal_entry_id' => $entry->id,
            ]);

            if (! $skipAudit) {
                event(new FinanceEvent(
                    audit: AuditEvent::JournalEntryPosted,
                    broadcastType: 'finance.journal.posted',
                    entityIds: [(string) $entry->id],
                    actor: $actor,
                    targetId: (string) $entry->id,
                    hint: [
                        'source_domain' => $posting->sourceDomain->value,
                        'amount_minor' => $debit,
                        'currency' => $posting->currency,
                    ],
                    auditMeta: [
                        'entry_number' => $entry->entry_number,
                        'source_domain' => $posting->sourceDomain->value,
                        'source_record_type' => $posting->sourceRecordType,
                        'source_record_id' => $posting->sourceRecordId,
                        'total_minor' => $debit,
                    ],
                ));
            }

            return ['entry' => $entry->load('lines'), 'replayed' => false];
        });
    }

    /**
     * @return array{0: int, 1: int} [debit, credit] in minor units
     */
    private function computeTotals(JournalPosting $posting): array
    {
        $debit = 0;
        $credit = 0;

        foreach ($posting->allLines() as $line) {
            if ($line->direction === PostingDirection::Debit) {
                $debit += $line->amountMinor;
            } else {
                $credit += $line->amountMinor;
            }
        }

        return [$debit, $credit];
    }

    /**
     * §08 — every referenced account must exist, be active and be postable.
     */
    private function assertAccountsPostable(JournalPosting $posting): void
    {
        $accountIds = array_values(array_unique(array_map(
            static fn (JournalLineDraft $l) => $l->accountId,
            $posting->allLines(),
        )));

        if ($accountIds === []) {
            return;
        }

        $accounts = ChartOfAccount::query()
            ->whereIn('id', $accountIds)
            ->get()
            ->keyBy('id');

        foreach ($accountIds as $id) {
            $account = $accounts->get($id);
            if ($account === null || ! $account->canReceivePosting()) {
                throw new ApiException(422, 'ACCOUNT_NOT_POSTABLE', 'Journal account is missing, inactive, or not eligible for postings.', [
                    'account_id' => $id,
                ]);
            }
        }
    }

    /**
     * §34 — resolve the period covering the business date and require it be open.
     * Fail-closed: a posting with no covering period is refused, never silently
     * dropped into an implicit "current" bucket.
     */
    private function resolveOpenPeriod(Carbon $postedAt): FinancialPeriod
    {
        // Compare on the business date in the display timezone (§34 / §8 storage).
        $tz = (string) config('lumex.business_timezone', 'Asia/Yerevan');
        $businessDate = $postedAt->copy()->timezone($tz)->format('Y-m-d');

        /** @var FinancialPeriod|null $period */
        $period = FinancialPeriod::query()
            ->where('starts_at', '<=', $businessDate)
            ->where('ends_at', '>=', $businessDate)
            ->orderBy('starts_at')
            ->lockForUpdate()
            ->first();

        if ($period === null) {
            throw new ApiException(409, 'PERIOD_NOT_FOUND', 'No financial period covers the posting date.', [
                'business_date' => $businessDate,
            ]);
        }

        $status = $period->status ?? FinancialPeriodStatus::Open;
        if (! $status->acceptsPostings()) {
            throw new ApiException(409, 'PERIOD_CLOSED', 'The financial period for this posting date is closed.', [
                'period' => $period->code,
                'status' => $status->value,
            ]);
        }

        return $period;
    }

    private function defaultJournal(): FinancialJournal
    {
        /** @var FinancialJournal|null $journal */
        $journal = FinancialJournal::query()->where('code', self::DEFAULT_JOURNAL)->where('is_active', true)->first()
            ?? FinancialJournal::query()->where('is_active', true)->first();

        if ($journal === null) {
            throw new ApiException(503, 'JOURNAL_NOT_CONFIGURED', 'No active financial journal is configured — seed the chart of accounts.');
        }

        return $journal;
    }

    private function isDuplicate(QueryException $e): bool
    {
        $message = $e->getMessage();

        return str_contains($message, 'UNIQUE constraint failed')
            || str_contains($message, 'Duplicate entry')
            || str_contains($message, 'SQLSTATE[23000]');
    }
}
