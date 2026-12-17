<?php

namespace App\Services\Finance;

use App\Enums\PostingDirection;
use InvalidArgumentException;

/**
 * A single immutable debit/credit line supplied to the FinanceEngine.
 *
 * Amounts are positive integer minor units; {@see PostingDirection} carries the
 * sign. Exact money — never a float (DATABASE_CONVENTIONS §5).
 */
final readonly class JournalLineDraft
{
    public function __construct(
        public int $accountId,
        public PostingDirection $direction,
        public int $amountMinor,
        public ?int $financialAccountId = null,
        public ?string $memo = null,
    ) {
        if ($amountMinor <= 0) {
            throw new InvalidArgumentException('Journal line amount must be a positive integer of minor units.');
        }
    }

    public static function debit(int $accountId, int $amountMinor, ?int $financialAccountId = null, ?string $memo = null): self
    {
        return new self($accountId, PostingDirection::Debit, $amountMinor, $financialAccountId, $memo);
    }

    public static function credit(int $accountId, int $amountMinor, ?int $financialAccountId = null, ?string $memo = null): self
    {
        return new self($accountId, PostingDirection::Credit, $amountMinor, $financialAccountId, $memo);
    }

    /** The mirror of this line — a debit becomes the same-magnitude credit and back. */
    public function mirrored(): self
    {
        return new self($this->accountId, $this->direction->opposite(), $this->amountMinor, $this->financialAccountId, $this->memo);
    }
}
