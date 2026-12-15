<?php

namespace App\Enums;

/**
 * Warehouse transfer lifecycle (Backend V4 §12).
 *
 * draft → approved → dispatched → partially_received → received; a transfer
 * may only be cancelled while it has not been dispatched. Post-dispatch
 * corrections go through compensating movements, never backstate rewrites.
 */
enum TransferStatus: string
{
    case Draft = 'draft';
    case Approved = 'approved';
    case Dispatched = 'dispatched';
    case PartiallyReceived = 'partially_received';
    case Received = 'received';
    case Cancelled = 'cancelled';

    public function canCancel(): bool
    {
        return in_array($this, [self::Draft, self::Approved], true);
    }

    public function isTerminal(): bool
    {
        return in_array($this, [self::Received, self::Cancelled], true);
    }

    public function label(): string
    {
        return __('inventory.transfer_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
