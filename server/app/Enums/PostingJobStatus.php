<?php

namespace App\Enums;

/**
 * Durable financial posting-job lifecycle (Backend V8.2 §04).
 *
 * A posting intent is written transactionally alongside the domain change it
 * describes (outbox), so it survives the commit even if the downstream posting
 * or process dies. The lifecycle is deliberately narrow:
 *
 *   pending    → awaiting first attempt or a retry after a transient failure
 *   processing → claimed by a worker (row-locked)
 *   posted     → FinanceEngine accepted a balanced entry (terminal success)
 *   failed     → retries exhausted or a permanent error; parked for review
 *   ignored    → intentionally skipped (e.g. zero-amount), terminal, no entry
 *
 * `posted`/`failed`/`ignored` are terminal: a finished intent is never re-run.
 */
enum PostingJobStatus: string
{
    case Pending = 'pending';
    case Processing = 'processing';
    case Posted = 'posted';
    case Failed = 'failed';
    case Ignored = 'ignored';

    public function isTerminal(): bool
    {
        return $this === self::Posted || $this === self::Failed || $this === self::Ignored;
    }

    /** Only pending rows are eligible to be claimed and processed. */
    public function isClaimable(): bool
    {
        return $this === self::Pending;
    }

    public function label(): string
    {
        $value = __('finance.posting_job_statuses.'.$this->value);

        // `__()` returns the dotted key when the entry is missing; fall back to
        // the machine value so an un-localised status still reads sensibly.
        return str_contains($value, '.') ? $this->value : $value;
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
