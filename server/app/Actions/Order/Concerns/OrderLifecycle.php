<?php

namespace App\Actions\Order\Concerns;

use App\Enums\OrderStatus;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\OrderStatusHistory;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Shared order-lifecycle plumbing (§21/§22).
 *
 * Centralises the two rules every lifecycle Action repeats: an EXPLICIT,
 * forward-only transition check (there is deliberately no generic status-mutation
 * endpoint — §21) and an APPEND-ONLY history row (never rewritten — §22). History
 * carries the responsible actor, request id and whether the entry is internal, so
 * the customer timeline can be filtered without leaking admin notes.
 */
trait OrderLifecycle
{
    protected function assertTransition(Order $order, OrderStatus $to): void
    {
        $from = $order->status;

        if ($from === $to) {
            // Re-applying the current state is a no-op, not an error (§24 idempotency).
            throw new ApiException(409, 'ALREADY_IN_STATE', __('orders.errors.ALREADY_IN_STATE'));
        }

        if (! $from->canTransitionTo($to)) {
            throw new ApiException(422, 'INVALID_TRANSITION', __('orders.errors.INVALID_TRANSITION'), [
                'from' => $from->value,
                'to' => $to->value,
                'allowed' => array_map(fn (OrderStatus $s): string => $s->value, $from->allowedTransitions()),
            ]);
        }
    }

    protected function recordHistory(
        Order $order,
        Request $request,
        string $kind,
        ?string $dimension,
        ?string $from,
        ?string $to,
        ?User $actor,
        ?string $reasonCode = null,
        ?string $note = null,
        bool $internal = false,
        array $metadata = [],
    ): void {
        OrderStatusHistory::query()->create([
            'order_id' => $order->id,
            'kind' => $kind,
            'dimension' => $dimension,
            'from_state' => $from,
            'to_state' => $to,
            'reason_code' => $reasonCode,
            'note' => $note,
            'internal' => $internal,
            'actor_id' => $actor?->id,
            'actor_role' => $this->actorRole($actor),
            'request_id' => (string) $request->attributes->get('lumex_request_id'),
            'metadata' => $metadata !== [] ? $metadata : null,
            'created_at' => now(),
        ]);
    }

    private function actorRole(?User $actor): string
    {
        if ($actor === null) {
            return 'system';
        }

        return array_intersect($actor->roleNames(), ['admin', 'manager']) !== [] ? 'admin' : 'customer';
    }
}
