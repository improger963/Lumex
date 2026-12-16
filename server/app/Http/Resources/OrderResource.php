<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Order;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Sales order projection (Backend V6 §29/§30/§36). ONE resource with two strict
 * channels: the customer view exposes only what the shopper is allowed to see
 * (frozen totals, address snapshot, non-internal timeline), while the admin view
 * adds the commercial evidence trail — pricing snapshot refs, allocations,
 * cancellation record, staff notes. COGS never leaves the admin channel and even
 * there it needs the separate products.costPrice grant. guest_access_token and
 * internal ids are never emitted on the customer side (§30).
 *
 * @mixin Order
 */
final class OrderResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    public function __construct(
        Order $order,
        private readonly bool $admin = false,
        private readonly bool $detail = true,
        private readonly bool $costed = false,
    ) {
        parent::__construct($order);
    }

    /** Compact row for list endpoints — same field budget on both channels. */
    public static function summary(Order $order, bool $admin = false): array
    {
        $self = new self($order, $admin, detail: false);

        return $self->resolve(request());
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var Order $o */
        $o = $this->resource;

        $out = [
            'id' => (string) $o->id,
            'orderNumber' => $o->order_number,
            'status' => $o->status->value,
            'paymentStatus' => $o->payment_status->value,
            'fulfillmentStatus' => $o->fulfillment_status->value,
            'deliveryStatus' => $o->delivery_status->value,
            'source' => $o->source->value,
            'currency' => $o->currency,
            'subtotal' => $this->major((int) $o->subtotal_minor),
            'discount' => $this->major((int) $o->discount_minor),
            'tax' => $this->major((int) $o->tax_minor),
            'deliveryFee' => $this->major((int) $o->delivery_fee_minor),
            'total' => $this->major((int) $o->total_minor),
            'couponCode' => $o->coupon_code,
            'customerNote' => $o->customer_note,
            'placedAt' => $o->placed_at?->toIso8601String(),
            'version' => (int) $o->version,
            'createdAt' => $o->created_at?->toIso8601String(),
        ];

        if (! $this->detail) {
            $out['itemCount'] = $o->relationLoaded('items') ? $o->items->count() : null;

            return $out;
        }

        $out['deliveryMethod'] = $o->delivery_method;
        $out['paymentMethod'] = $o->payment_method;
        $out['confirmedAt'] = $o->confirmed_at?->toIso8601String();
        $out['completedAt'] = $o->completed_at?->toIso8601String();
        $out['cancelledAt'] = $o->cancelled_at?->toIso8601String();
        $out['updatedAt'] = $o->updated_at?->toIso8601String();

        $items = $o->relationLoaded('items') ? $o->items : $o->items()->get();
        $out['items'] = $items
            ->map(fn ($i): array => OrderItemResource::make($i, $this->admin, $this->costed)->resolve($request))
            ->all();

        $addresses = $o->relationLoaded('addresses') ? $o->addresses : $o->addresses()->get();
        $out['addresses'] = $addresses
            ->map(fn ($a): array => OrderAddressResource::make($a, $this->admin)->resolve($request))
            ->all();
        $out['shippingAddress'] = $out['addresses'][0] ?? null;

        $history = $o->relationLoaded('statusHistory')
            ? $o->statusHistory
            : $o->statusHistory()->where('kind', 'status')->orderByDesc('id')->get();
        $out['timeline'] = $history
            ->filter(fn ($h): bool => $this->admin || ! (bool) $h->internal)
            ->map(fn ($h): array => OrderStatusHistoryResource::make($h, $this->admin)->resolve($request))
            ->values()
            ->all();

        if (! $this->admin) {
            return $out;
        }

        // Staff channel: the commercial evidence trail (§19) + operational state (§23/§26).
        $out['userId'] = $o->user_id !== null ? (string) $o->user_id : null;
        $out['createdByStaffId'] = $o->created_by_staff_id !== null ? (string) $o->created_by_staff_id : null;
        $out['pricingRevision'] = $o->pricing_revision;
        $out['checkoutSessionId'] = $o->checkout_session_id !== null ? (string) $o->checkout_session_id : null;
        $out['couponReservationId'] = $o->coupon_reservation_id;
        $out['pricingSnapshot'] = $o->pricingSnapshot !== null
            ? OrderPricingSnapshotResource::make($o->pricingSnapshot)->resolve($request)
            : null;

        if ($o->cancellation !== null) {
            $out['cancellation'] = [
                'reasonCode' => $o->cancellation->reason_code,
                'reasonNote' => $o->cancellation->reason_note,
                'cancelledByType' => $o->cancellation->cancelled_by_type,
                'restocked' => (bool) $o->cancellation->restocked,
                'physicalAlreadyIssued' => (bool) $o->cancellation->physical_already_issued,
                'couponReleased' => (bool) $o->cancellation->coupon_released,
                'refundObligation' => $o->cancellation->refund_obligation,
                'cancelledAt' => $o->cancellation->cancelled_at?->toIso8601String(),
            ];
        }

        $allocations = $o->relationLoaded('allocations') ? $o->allocations : $o->allocations()->get();
        $out['allocations'] = $allocations
            ->map(static fn ($al): array => [
                'id' => (string) $al->id,
                'orderItemId' => $al->order_item_id !== null ? (string) $al->order_item_id : null,
                'warehouseId' => $al->warehouse_id !== null ? (string) $al->warehouse_id : null,
                'warehouseName' => $al->warehouse?->name,
                'sellableType' => $al->sellable_type,
                'sellableId' => (string) $al->sellable_id,
                'quantity' => (float) $al->quantity,
                'status' => $al->status instanceof \BackedEnum ? $al->status->value : $al->status,
                'consumedAt' => $al->consumed_at?->toIso8601String(),
                'releasedAt' => $al->released_at?->toIso8601String(),
                'releaseReason' => $al->release_reason,
            ])
            ->all();

        $notes = $o->relationLoaded('notes') ? $o->notes : $o->notes()->get();
        $out['notes'] = $notes
            ->map(static fn ($n): array => [
                'id' => (string) $n->id,
                'authorRole' => $n->author_role,
                'visibility' => $n->visibility,
                'body' => $n->body,
                'createdAt' => $n->created_at?->toIso8601String(),
            ])
            ->all();

        $documents = $o->relationLoaded('documents') ? $o->documents : $o->documents()->get();
        $out['documents'] = $documents
            ->map(static fn ($d): array => [
                'id' => (string) $d->id,
                'kind' => $d->kind instanceof \BackedEnum ? $d->kind->value : $d->kind,
                'fileName' => $d->file_name,
                'visibility' => $d->visibility,
                'generatedAt' => $d->generated_at?->toIso8601String(),
            ])
            ->all();

        return $out;
    }
}
