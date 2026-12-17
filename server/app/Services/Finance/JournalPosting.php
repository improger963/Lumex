<?php

namespace App\Services\Finance;

use App\Enums\JournalSourceDomain;
use Illuminate\Support\Carbon;

/**
 * An immutable request to post one balanced double-entry journal entry.
 *
 * Carries the authoritative source stamp (domain + source-record reference +
 * source-event idempotency token) the FinanceEngine requires (§10), plus the
 * debit/credit lines. Construct via the fluent helpers; it holds no business
 * logic — all invariants are enforced centrally in FinanceEngine (§06).
 */
final class JournalPosting
{
    /** @var list<JournalLineDraft> */
    private array $lines = [];

    public function __construct(
        public readonly JournalSourceDomain $sourceDomain,
        public readonly string $sourceEventId,
        public readonly string $currency = 'AMD',
        public readonly ?Carbon $postedAt = null,
        public readonly ?string $sourceRecordType = null,
        public readonly ?string $sourceRecordId = null,
        public readonly ?string $description = null,
    ) {}

    public function line(JournalLineDraft $line): self
    {
        $this->lines[] = $line;

        return $this;
    }

    /**
     * @param  list<JournalLineDraft>  $lines
     */
    public function lines(array $lines): self
    {
        foreach ($lines as $line) {
            $this->line($line);
        }

        return $this;
    }

    /**
     * @return list<JournalLineDraft>
     */
    public function allLines(): array
    {
        return $this->lines;
    }

    public function effectivePostedAt(): Carbon
    {
        return $this->postedAt ?? Carbon::now();
    }
}
