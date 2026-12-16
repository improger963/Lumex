<?php

namespace App\Enums;

/**
 * Promotion lifecycle (Backend V5 §17).
 *
 * Stored status is the operator intent; the *effective* state at a point in
 * time additionally requires the starts_at/ends_at window, evaluated directly
 * against the Asia/Yerevan business clock (UTC storage) — jobs only support,
 * they never gate pricing (§17). Scheduled/Expired are derived views of an
 * Active row outside its window; they exist so APIs can report truthfully.
 *
 * Only Active (and Scheduled, for "from" teasers) promotions may carry
 * discount display; Draft/Paused/Expired/Archived never reduce a price (§13).
 */
enum PromotionStatus: string
{
    case Draft = 'draft';
    case Scheduled = 'scheduled';
    case Active = 'active';
    case Paused = 'paused';
    case Expired = 'expired';
    case Archived = 'archived';

    /** Can this row lower a price right now, ignoring the time window? */
    public function canPrice(): bool
    {
        return in_array($this, [self::Active, self::Scheduled], true);
    }

    /** Rows outside draft/archived can be resumed or finished by operators. */
    public function isEditable(): bool
    {
        return ! in_array($this, [self::Archived], true);
    }

    public function isTerminal(): bool
    {
        return $this === self::Archived;
    }

    /**
     * Resolve the effective lifecycle state for an Active/Scheduled row given
     * its window — the single place window arithmetic happens (§17).
     */
    public function effective(?int $startsAt, ?int $endsAt, ?int $now = null): self
    {
        $now ??= time();

        return match ($this) {
            // Scheduled is just "Active before its window" — one evaluation for both.
            self::Active, self::Scheduled => match (true) {
                $startsAt !== null && $startsAt > $now => self::Scheduled,
                $endsAt !== null && $endsAt <= $now => self::Expired,
                default => self::Active,
            },
            default => $this,
        };
    }

    public function label(): string
    {
        return __('promotions.promotion_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
