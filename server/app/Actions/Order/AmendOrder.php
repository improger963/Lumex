<?php

namespace App\Actions\Order;

use App\Actions\Order\Concerns\OrderLifecycle;
use App\Actions\Order\Concerns\RecordsOrderMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Order;
use App\Models\OrderNote;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Authorized order amendments (Backend V6 §27).
 *
 * This path is deliberately NON-COMMERCIAL: it corrects contact details, delivery
 * instructions and notes, and nothing that touches money or stock. §27 is explicit
 * that price changes must go through PricingEngine and quantity changes through
 * InventoryEngine — both of which re-issue immutable snapshots — so a plain amend
 * refuses to overwrite the frozen commercial record. A completed or cancelled order
 * is immutable here (§27 "prevent unauthorized changes to completed or cancelled").
 *
 * Every accepted change is journaled (append-only) and audited with the changed
 * field names, so the operational correction is fully traceable.
 *
 * @param  array<string,mixed>  $input
 */
final class AmendOrder
{
    use OrderLifecycle, RecordsOrderMutation;

    private const CONTACT_FIELDS = ['contact_name', 'phone', 'email', 'region', 'city', 'street', 'building', 'apartment', 'postal_code', 'country'];

    public function __construct(private readonly Request $request) {}

    /** @return array{order: Order, changed: list<string>} */
    public function handle(Order $order, ?User $actor, array $input, ?int $expectedVersion = null): array
    {
        if ($order->status->isTerminal()) {
            throw new ApiException(422, 'CANNOT_AMEND', __('orders.errors.CANNOT_AMEND'), ['status' => $order->status->value]);
        }

        if (array_key_exists('quantity_changes', $input) || array_key_exists('pricing_changes', $input)) {
            // §27 — commercial/quantity edits require the re-quote / re-reserve Actions, never this one.
            throw new ApiException(422, 'COMMERCIAL_AMEND_REQUIRED', __('orders.errors.COMMERCIAL_AMEND_REQUIRED'));
        }

        $this->guardVersion((int) $order->version, $expectedVersion);

        $changed = [];
        $address = $order->addresses()->orderByDesc('kind')->orderBy('id')->first();

        foreach (self::CONTACT_FIELDS as $f) {
            if (! array_key_exists($f, $input) || $address === null) {
                continue;
            }
            $column = $f === 'contact_name' ? 'recipient_name' : $f;
            if ((string) $address->{$column} !== (string) $input[$f]) {
                $address->{$column} = $input[$f];
                $changed[] = $f;
            }
        }

        if ($address !== null && $changed !== []) {
            $address->save();
        }

        if (array_key_exists('delivery_instructions', $input) && $address !== null
            && (string) $address->delivery_instructions !== (string) $input['delivery_instructions']) {
            $address->delivery_instructions = $input['delivery_instructions'];
            $address->save();
            $changed[] = 'delivery_instructions';
        }

        if (array_key_exists('customer_note', $input) && (string) $order->customer_note !== (string) $input['customer_note']) {
            $order->customer_note = $input['customer_note'];
            $changed[] = 'customer_note';
        }

        if ($changed !== []) {
            $order->save();
            $this->bumpVersion($order);

            $this->recordHistory(
                $order,
                $this->request,
                'amendment',
                null,
                null,
                null,
                $actor,
                reasonCode: 'amended',
                internal: false,
                metadata: ['fields' => $changed],
            );

            $this->emit(
                $this->request,
                AuditEvent::OrderAddressAmended,
                'order.amended',
                ['order' => (string) $order->id, 'order_number' => $order->order_number],
                $actor,
                targetType: 'order',
                targetId: (string) $order->id,
                changedFields: $changed,
                version: $order->version,
                customerUserId: $order->user_id,
            );
        }

        // Notes are additive and never mutate the order row itself (§27/§33).
        if (filled($input['internal_note'] ?? null)) {
            OrderNote::query()->create([
                'order_id' => $order->id,
                'author_id' => $actor?->id,
                'author_role' => $this->actorRole($actor),
                'visibility' => 'internal',
                'body' => (string) $input['internal_note'],
            ]);
            $this->recordHistory($order, $this->request, 'note', null, null, null, $actor, reasonCode: 'note_added', internal: true);
            $changed[] = 'internal_note';
        }

        return ['order' => $order->refresh(), 'changed' => $changed];
    }
}
