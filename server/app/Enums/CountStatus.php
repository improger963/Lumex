<?php

namespace App\Enums;

/**
 * Physical inventory count lifecycle (Backend V4 §13).
 *
 * draft → in_progress → pending_approval → completed (approved differences are
 * applied through the adjustment engine at completion); cancelled is reachable
 * from any non-terminal state.
 */
enum CountStatus: string
{
    case Draft = 'draft';
    case InProgress = 'in_progress';
    case PendingApproval = 'pending_approval';
    case Completed = 'completed';
    case Cancelled = 'cancelled';

    public function isTerminal(): bool
    {
        return in_array($this, [self::Completed, self::Cancelled], true);
    }

    public function acceptsCountLines(): bool
    {
        return in_array($this, [self::Draft, self::InProgress], true);
    }

    public function label(): string
    {
        return __('inventory.count_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
