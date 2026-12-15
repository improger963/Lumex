<?php

namespace App\Enums;

/**
 * Purchase order lifecycle (Backend V4 §16).
 *
 * draft → pending_approval → approved → ordered → partially_received →
 * received → closed; cancelled is allowed until goods start arriving. The
 * commercial snapshot (prices, totals, FX) freezes at approval — later edits
 * of supplier data never rewrite an approved document (§16 / §17).
 */
enum PurchaseOrderStatus: string
{
    case Draft = 'draft';
    case PendingApproval = 'pending_approval';
    case Approved = 'approved';
    case Ordered = 'ordered';
    case PartiallyReceived = 'partially_received';
    case Received = 'received';
    case Cancelled = 'cancelled';
    case Closed = 'closed';

    public function isTerminal(): bool
    {
        return in_array($this, [self::Cancelled, self::Closed], true);
    }

    /** Editable lines only exist before approval (§16). */
    public function isEditable(): bool
    {
        return in_array($this, [self::Draft, self::PendingApproval], true);
    }

    /** Receipts may only post against these states (§17). */
    public function isReceivable(): bool
    {
        return in_array($this, [self::Approved, self::Ordered, self::PartiallyReceived], true);
    }

    public function canCancel(): bool
    {
        return in_array($this, [self::Draft, self::PendingApproval, self::Approved, self::Ordered], true);
    }

    public function label(): string
    {
        return __('procurement.purchase_order_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
