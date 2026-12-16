<?php

namespace App\Enums;

/**
 * Commercial order lifecycle (Backend V6 §21).
 *
 * This is ONE of four independent state dimensions on an order — payment,
 * fulfillment and delivery each have their own enum and never imply one
 * another (§21: "do not treat payment completion as delivery completion").
 * Transitions are explicit and forward-only except for the Cancelled edge;
 * there is deliberately no generic status-mutation endpoint (§21/§32).
 *
 * The legacy demo tokens map here at the frontend boundary (new→pending,
 * packed→preparing/ready_for_pickup, returned→ a delivery dimension, not a
 * status), so the server is authoritative without losing established meaning.
 */
enum OrderStatus: string
{
    case Pending = 'pending';
    case Confirmed = 'confirmed';
    case Processing = 'processing';
    case Preparing = 'preparing';
    case ReadyForPickup = 'ready_for_pickup';
    case Shipped = 'shipped';
    case Delivered = 'delivered';
    case Completed = 'completed';
    case Cancelled = 'cancelled';

    /**
     * Allowed forward edges. Any cancellation is additionally gated by
     * `isCancellable()` (§26) — stock may already have been issued.
     *
     * @return list<self>
     */
    public function allowedTransitions(): array
    {
        return match ($this) {
            self::Pending => [self::Confirmed, self::Cancelled],
            self::Confirmed => [self::Processing, self::ReadyForPickup, self::Cancelled],
            self::Processing => [self::Preparing, self::ReadyForPickup, self::Shipped, self::Cancelled],
            self::Preparing => [self::ReadyForPickup, self::Shipped, self::Cancelled],
            self::ReadyForPickup => [self::Shipped, self::Delivered, self::Completed, self::Cancelled],
            self::Shipped => [self::Delivered, self::Completed],
            self::Delivered => [self::Completed],
            self::Completed, self::Cancelled => [],
        };
    }

    public function canTransitionTo(self $to): bool
    {
        return in_array($to, $this->allowedTransitions(), true);
    }

    /** Terminal states cannot be re-opened or mutated (§27). */
    public function isTerminal(): bool
    {
        return $this === self::Completed || $this === self::Cancelled;
    }

    /**
     * Before physical issue a customer/admin may cancel and reservations are
     * released; after it, cancellation must route through the return workflow
     * (§26) rather than silently restoring inventory.
     */
    public function isCancellable(): bool
    {
        return in_array($this, [self::Pending, self::Confirmed, self::Processing, self::Preparing], true);
    }

    public function label(): string
    {
        return __('orders.order_statuses.'.$this->value);
    }

    /**
     * @return list<string>
     */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
