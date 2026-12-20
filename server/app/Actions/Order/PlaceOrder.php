<?php

namespace App\Actions\Order;

use App\Actions\Order\Concerns\RecordsOrderMutation;
use App\Actions\Pricing\ConsumeCoupon;
use App\Actions\Pricing\ReserveCoupon;
use App\Enums\AuditEvent;
use App\Enums\CartStatus;
use App\Enums\CheckoutStatus;
use App\Enums\MovementType;
use App\Enums\OrderAllocationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderSource;
use App\Enums\OrderStatus;
use App\Enums\PriceQuotePurpose;
use App\Enums\ReservationStatus;
use App\Exceptions\ApiException;
use App\Models\CheckoutSession;
use App\Models\Coupon;
use App\Models\CustomerAddress;
use App\Models\InventoryBalance;
use App\Models\InventoryReservation;
use App\Models\Order;
use App\Models\OrderAddress;
use App\Models\OrderIdempotencyRecord;
use App\Models\OrderInventoryAllocation;
use App\Models\OrderItem;
use App\Models\OrderPricingSnapshot;
use App\Models\OrderStatusHistory;
use App\Models\Product;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Cart\CartEngine;
use App\Services\Checkout\CheckoutEngine;
use App\Services\Delivery\DeliveryTariffResolver;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingTransaction;
use App\Services\Pricing\QuoteResult;
use App\Services\Pricing\QuoteService;
use App\Support\DocumentNumbers;
use App\Support\Qty;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * THE authoritative order-placement transaction (Backend V6 §15-§20, §23-§25).
 *
 * One Action, one atomic MySQL transaction. It coordinates — and is the ONLY
 * place that coordinates — checkout re-validation (§14), a fresh PricingEngine
 * quotation, order + immutable item/commercial/address snapshots (§18-§20), the
 * InventoryEngine reservations that fence stock (§23), and the coupon reserve +
 * consume pair (§25), then completes the cart and flips the session to Placed.
 *
 * Guardrails baked in here:
 *   • Never trusts the browser: totals come from CheckoutEngine::finalValidation,
 *     re-run at the real clock; a material change must be confirmed first (§14).
 *   • No overselling: every unit is fenced by InventoryEngine::apply under
 *     lockForUpdate inside the same transaction — the balance can never go
 *     available < 0, so two concurrent placements cannot both take the last unit.
 *   • No duplicate orders / double coupon use: database-backed idempotency on
 *     (scope_key, idempotency_key); a replayed key returns the original order.
 *   • No external calls inside the transaction; events fire only after commit.
 *
 * The reservation is created COMMITTED (expires_at = null) so a confirmed order
 * can never lose its stock to a temporary checkout hold expiring (§24); physical
 * issue happens later at fulfilment, which consumes the same reservation once.
 */
final class PlaceOrder
{
    use RecordsOrderMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CheckoutEngine $checkout,
        private readonly CartEngine $cart,
        private readonly QuoteService $quotes,
        private readonly InventoryEngine $inventory,
        private readonly SellableItems $sellables,
        private readonly ReserveCoupon $reserveCoupon,
        private readonly ConsumeCoupon $consumeCoupon,
        private readonly PricingTransaction $tx,
        private readonly DeliveryTariffResolver $tariffs,
    ) {}

    /**
     * @param  array<string,mixed>  $context  confirmed(bool), source(string), customer_note,
     *                                        shipping_address(array), staff_id(?int), visitor_id
     * @return array{order: Order, replayed: bool}
     */
    public function handle(
        CheckoutSession $session,
        ?User $user,
        ?string $guestToken,
        ?string $idempotencyKey,
        array $context = [],
    ): array {
        // §16 — placement is idempotent by contract; there is no anonymous retry-safe path.
        if ($idempotencyKey === null || $idempotencyKey === '') {
            throw new ApiException(422, 'IDEMPOTENCY_REQUIRED', __('checkout.errors.IDEMPOTENCY_REQUIRED'));
        }

        // §11/§36 — the caller may be a guest holding a token or the owning customer.
        $this->checkout->assertOwnership($session, $user, $guestToken);

        $scopeKey = $this->scopeKey($session, $user, $guestToken);
        $fingerprint = $this->fingerprint($session, $context);

        // §16 — replay BEFORE any live re-validation: a completed claim returns the
        // original order even though the session itself is already Placed, and the
        // fingerprint is request-stable (never derived from a re-run quotation).
        $prior = OrderIdempotencyRecord::query()
            ->where('scope_key', $scopeKey)
            ->where('idempotency_key', $idempotencyKey)
            ->first();

        if ($prior !== null && $prior->isCompleted() && (int) $prior->order_id !== 0) {
            if (! hash_equals($prior->request_fingerprint, $fingerprint)) {
                throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', __('checkout.errors.IDEMPOTENCY_CONFLICT'));
            }

            return ['order' => Order::query()->with($this->relations())->findOrFail($prior->order_id), 'replayed' => true];
        }

        // §14 — re-quote at the real clock; surface a material change instead of charging a new amount silently.
        // BUG-013: if the session never recorded a zone but this placement carries
        // one (inline address / manual order), adopt it so the re-quote charges
        // the same zone tariff the storefront displayed.
        $inlineRegion = (string) ($context['shipping_address']['region'] ?? '');
        if ($inlineRegion !== '' && (string) ($session->delivery_region ?? '') === '') {
            $session->delivery_region = $inlineRegion;
        }
        $val = $this->checkout->finalValidation($session, $user);
        /** @var QuoteResult $quote */
        $quote = $val['quote'];
        $totals = $val['totals'];

        if ($val['confirmation_required'] && ! (bool) ($context['confirmed'] ?? false)) {
            throw new ApiException(409, 'CONFIRMATION_REQUIRED', __('checkout.errors.CONFIRMATION_REQUIRED'), [
                'totals' => $totals,
                'pricing_revision' => $quote->pricingRevision,
            ]);
        }

        // §25 — a coupon benefit is redeemed against a customer identity; a guest cannot consume it.
        $couponApplied = ($quote->coupon['valid'] ?? false) && ($quote->coupon['code'] ?? null) !== null;
        if ($user === null && $couponApplied) {
            throw new ApiException(403, 'COUPON_AUTH_REQUIRED', __('checkout.errors.COUPON_AUTH_REQUIRED'));
        }

        // Payment boundary (§13): an unselectable method (e.g. an online provider) can never place.
        $payment = $session->payment_snapshot ?? [];
        if ($session->payment_method !== null && ($payment['available'] ?? false) !== true) {
            throw new ApiException(422, 'PAYMENT_METHOD_INVALID', __('checkout.errors.PAYMENT_METHOD_INVALID'));
        }

        try {
            $orderId = $this->inventory->run(function () use ($session, $user, $guestToken, $quote, $totals, $context, $scopeKey, $idempotencyKey, $fingerprint, $couponApplied): int {
                return $this->place($session, $user, $guestToken, $quote, $totals, $context, $scopeKey, $idempotencyKey, $fingerprint, $couponApplied);
            });
        } catch (QueryException $e) {
            // Lost the idempotency race: the winner has committed — replay it.
            if ($this->tx->isDuplicateKey($e)) {
                $won = OrderIdempotencyRecord::query()
                    ->where('scope_key', $scopeKey)
                    ->where('idempotency_key', $idempotencyKey)
                    ->first();

                if ($won !== null && $won->isCompleted() && $won->order_id !== null) {
                    if (! hash_equals($won->request_fingerprint, $fingerprint)) {
                        throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', __('checkout.errors.IDEMPOTENCY_CONFLICT'));
                    }

                    return ['order' => Order::query()->with($this->relations())->findOrFail($won->order_id), 'replayed' => true];
                }
            }

            throw $e;
        }

        // §35/§37 — audit + realtime are emitted only after the transaction commits.
        $order = Order::query()->with($this->relations())->findOrFail($orderId);

        $this->emit(
            $this->request,
            AuditEvent::OrderPlaced,
            'order.placed',
            ['order' => (string) $order->id, 'order_number' => $order->order_number],
            $user,
            targetType: 'order',
            targetId: (string) $order->id,
            hint: ['order_number' => $order->order_number, 'total_minor' => $order->total_minor],
            changedFields: ['status'],
            version: $order->version,
            auditMeta: [
                'source' => (string) $order->source->value,
                'payment_method' => $order->payment_method,
                'delivery_method' => $order->delivery_method,
                'currency' => $order->currency,
                'total_minor' => $order->total_minor,
                'coupon_code' => $order->coupon_code,
            ],
            customerUserId: $order->user_id,
        );

        return ['order' => $order, 'replayed' => false];
    }

    /**
     * The single atomic body: idempotency claim → order → items+reservations →
     * coupon → snapshots → address → cart/session completion → claim completion.
     *
     * @param  array<string,mixed>  $totals
     * @param  array<string,mixed>  $context
     */
    private function place(
        CheckoutSession $session,
        ?User $user,
        ?string $guestToken,
        QuoteResult $quote,
        array $totals,
        array $context,
        string $scopeKey,
        string $idempotencyKey,
        string $fingerprint,
        bool $couponApplied,
    ): int {
        // Claim the idempotency slot first so a concurrent duplicate blocks on it.
        OrderIdempotencyRecord::query()->create([
            'uuid' => (string) Str::uuid(),
            'scope_key' => $scopeKey,
            'idempotency_key' => $idempotencyKey,
            'user_id' => $user?->id,
            'request_fingerprint' => $fingerprint,
            'status' => 'processing',
            'expires_at' => now()->addMinutes(30),
        ]);

        $deliveryFee = (int) ($totals['delivery_fee_minor'] ?? 0);

        /** @var Order $order */
        $order = Order::query()->create([
            'uuid' => (string) Str::uuid(),
            'order_number' => DocumentNumbers::next('ORD', 'orders', 'order_number', 'Ymd'),
            'guest_access_token' => $user === null ? bin2hex(random_bytes(24)) : null,
            'user_id' => $user?->id,
            'created_by_staff_id' => $context['staff_id'] ?? null,
            'source' => OrderSource::tryFrom((string) ($context['source'] ?? 'website')) ?? OrderSource::Website,
            'visitor_id' => $context['visitor_id'] ?? null,
            'status' => OrderStatus::Pending,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => $this->initialDeliveryStatus($session),
            'payment_method' => $session->payment_method,
            'delivery_method' => $session->delivery_method,
            'currency' => $quote->currency,
            'subtotal_minor' => (int) $totals['subtotal_minor'],
            'discount_minor' => (int) $totals['discount_minor'],
            'tax_minor' => (int) $totals['tax_minor'],
            'delivery_fee_minor' => $deliveryFee,
            'total_minor' => (int) $totals['total_minor'],
            'pricing_revision' => $quote->pricingRevision,
            'coupon_code' => $couponApplied ? (string) $quote->coupon['code'] : null,
            'checkout_session_id' => $session->id,
            'customer_note' => $context['customer_note'] ?? null,
            'placed_at' => now(),
            'version' => 1,
        ]);

        $this->buildItems($order, $quote, $idempotencyKey, $user);

        if ($couponApplied && $user !== null) {
            $this->applyCoupon($order, $user, $quote, $idempotencyKey);
        }

        $this->persistPricingSnapshot($order, $session, $quote, $totals, $deliveryFee);
        $this->persistAddress($order, $session, $user, $context, $deliveryFee);

        // §15 — cart completion + checkout terminal state, in the same transaction.
        if ($session->cart !== null) {
            $session->cart->forceFill(['status' => CartStatus::Converted])->save();
        }

        $session->forceFill([
            'status' => CheckoutStatus::Placed,
            'placed_order_id' => $order->id,
        ])->save();
        $this->bumpVersion($session);

        // §22 — the very first timeline entry.
        OrderStatusHistory::query()->create([
            'order_id' => $order->id,
            'kind' => 'status',
            'dimension' => 'status',
            'from_state' => null,
            'to_state' => OrderStatus::Pending->value,
            'reason_code' => 'placed',
            'internal' => false,
            'actor_id' => $user?->id,
            'actor_role' => $user === null ? 'customer' : ($this->isStaff($user) ? 'admin' : 'customer'),
            'request_id' => (string) $this->request->attributes->get('lumex_request_id'),
            'metadata' => ['order_number' => $order->order_number],
            'created_at' => now(),
        ]);

        // Freeze the replayable result and close the idempotency slot.
        OrderIdempotencyRecord::query()
            ->where('scope_key', $scopeKey)
            ->where('idempotency_key', $idempotencyKey)
            ->update([
                'status' => 'completed',
                'order_id' => $order->id,
                'response_snapshot' => ['order_id' => $order->id, 'order_number' => $order->order_number, 'total_minor' => $order->total_minor],
                'completed_at' => now(),
            ]);

        return (int) $order->id;
    }

    /**
     * §18 item snapshots + §23 inventory reservations. Lines are reserved in a
     * deterministic (sellable_type, sellable_id) order so concurrent multi-line
     * orders take balance locks in the same sequence and cannot deadlock (§09).
     */
    private function buildItems(Order $order, QuoteResult $quote, string $idempotencyKey, ?User $user): void
    {
        $lines = $quote->lines;
        usort($lines, fn (array $a, array $b): int => [$a['sellable_type'], (int) $a['sellable_id']] <=> [$b['sellable_type'], (int) $b['sellable_id']]);

        $goodsNet = max(0, $quote->subtotalMinor - $quote->discountMinor);
        $taxTotal = (int) ($quote->tax['tax_minor'] ?? 0);
        $taxAssigned = 0;

        foreach ($lines as $index => $line) {
            $type = (string) $line['sellable_type'];
            $id = (int) $line['sellable_id'];
            $qty = (string) $line['quantity'];
            $resolved = $this->sellables->resolve($type, $id);
            /** @var Product $product */
            $product = $resolved['product'];
            $product->loadMissing(['translations', 'images']);

            $lineTotal = (int) $line['line_total_minor'];
            $isLast = $index === count($lines) - 1;
            $taxAlloc = $isLast
                ? $taxTotal - $taxAssigned
                : ($goodsNet > 0 ? intdiv($taxTotal * $lineTotal, $goodsNet) : 0);
            $taxAssigned += $taxAlloc;

            /** @var OrderItem $item */
            $item = OrderItem::query()->create([
                'order_id' => $order->id,
                'product_id' => (int) $product->id,
                'variant_id' => $resolved['variant']?->id,
                'sellable_type' => $type,
                'sellable_id' => $id,
                'sku' => $resolved['variant']?->sku ?? $product->sku,
                'manufacturer_model' => $product->manufacturer_model,
                'name_hy' => $product->translationValue('name', 'hy') ?? $product->sku,
                'name_ru' => $product->translationValue('name', 'ru') ?? $product->sku,
                'attributes_snapshot' => $this->attributeSnapshot($product),
                'variant_config_snapshot' => $resolved['variant']?->combination,
                'image_path' => $product->images->first()?->path,
                'unit' => (string) $resolved['unit'],
                'quantity' => $qty,
                'unit_base_minor' => (int) $line['unit_base_minor'],
                'unit_applied_minor' => (int) $line['unit_final_minor'],
                'line_discount_minor' => (int) ($line['line_discount_minor'] ?? 0),
                'cart_allocation_minor' => (int) ($line['cart_discount_minor'] ?? $line['breakdown']['cart_allocation_minor'] ?? 0),
                'tax_alloc_minor' => $taxAlloc,
                'line_total_minor' => $lineTotal,
                'currency' => $quote->currency,
                'cost_minor' => null, // filled from the reserved balance below (§19 COGS)
                'commercial_refs' => $this->commercialRefs($line),
                'fulfilled_qty' => '0.000',
            ]);

            $this->reserveLine($order, $item, $resolved, $qty, $idempotencyKey, $user);
        }
    }

    /** §23/§24 — fence the units on the best single warehouse and mirror the hold. */
    private function reserveLine(Order $order, OrderItem $item, array $resolved, string $qty, string $idempotencyKey, ?User $user): void
    {
        $warehouse = $this->pickWarehouse($resolved['type'], (int) $resolved['id'], $qty);

        $applied = $this->inventory->apply($resolved, $warehouse, MovementType::ReservationCreated, $qty, [
            'reference_type' => 'order',
            'reference_id' => (string) $order->id,
            'reference_number' => $order->order_number,
            'reason' => 'order_placement',
            'actor' => $user,
            'idempotency_key' => 'order:'.$order->id.':'.$resolved['type'].':'.$resolved['id'],
        ]);

        // A committed hold: expires_at stays null so the checkout sweep can never
        // strip a confirmed order of its stock (§24); fulfilment consumes it once.
        /** @var InventoryReservation $reservation */
        $reservation = InventoryReservation::query()->create([
            'uuid' => (string) Str::uuid(),
            'sellable_type' => $resolved['type'],
            'sellable_id' => (int) $resolved['id'],
            'product_id' => (int) $resolved['product']->id,
            'variant_id' => $resolved['variant']?->id,
            'warehouse_id' => $warehouse->id,
            'quantity' => $qty,
            'status' => ReservationStatus::Active,
            'reference_type' => 'order',
            'reference_id' => (string) $order->id,
            'user_id' => $user?->id,
            'expires_at' => null,
        ]);

        OrderInventoryAllocation::query()->create([
            'order_id' => $order->id,
            'order_item_id' => $item->id,
            'inventory_reservation_id' => $reservation->id,
            'reservation_uuid' => $reservation->uuid,
            'warehouse_id' => $warehouse->id,
            'sellable_type' => $resolved['type'],
            'sellable_id' => (int) $resolved['id'],
            'quantity' => $qty,
            'status' => OrderAllocationStatus::Reserved,
        ]);

        // COGS snapshot from the reserved balance — confidential, never surfaced.
        $cost = $applied['balance']->avg_cost_minor;
        if ($cost !== null) {
            $item->forceFill(['cost_minor' => (int) $cost])->save();
        }
    }

    /** Highest-available active warehouse that can cover the line (§23). */
    private function pickWarehouse(string $type, int $id, string $qty): Warehouse
    {
        /** @var Collection<int, InventoryBalance> $balances */
        $balances = InventoryBalance::query()
            ->forSellable($type, $id)
            ->whereHas('warehouse', fn ($q) => $q->where('is_active', true))
            ->with('warehouse')
            ->get()
            ->filter(fn (InventoryBalance $b): bool => $b->warehouse !== null)
            ->sortByDesc(fn (InventoryBalance $b): string => $b->availableQty())
            ->values();

        $cover = $balances->first(fn (InventoryBalance $b): bool => Qty::gte($b->availableQty(), $qty));
        $best = $cover ?? $balances->first();

        if ($best === null) {
            throw new ApiException(409, 'OUT_OF_STOCK', __('checkout.errors.OUT_OF_STOCK'));
        }

        // Let InventoryEngine fence availability; if it cannot cover, it throws
        // INSUFFICIENT_STOCK and the whole order rolls back (no oversell, no partial).
        return Warehouse::query()->findOrFail($best->warehouse_id);
    }

    /** §25 — reserve then consume the coupon inside the placement transaction. */
    private function applyCoupon(Order $order, User $user, QuoteResult $quote, string $idempotencyKey): void
    {
        $coupon = Coupon::query()->lookup((string) $quote->coupon['code'])->first();

        if ($coupon === null) {
            throw new ApiException(422, 'COUPON_NOT_ELIGIBLE', __('checkout.errors.COUPON_NOT_ELIGIBLE'));
        }

        $ctx = PricingContext::forUser($user, (string) $quote->coupon['code']);
        // ReserveCoupon is anchored to a persisted checkout quote (subtotal + user match).
        $priceQuote = $this->quotes->store($quote, $ctx, PriceQuotePurpose::Checkout, $user, 'order:'.$order->id.':quote');

        $reserved = $this->reserveCoupon->handle($user, $coupon, $priceQuote, [
            'idempotencyKey' => 'order:'.$order->id.':coupon:reserve',
        ]);

        $consumed = $this->consumeCoupon->handle($user, $reserved['reservation']);

        $order->forceFill(['coupon_reservation_id' => (string) $consumed['redemption']->id])->save();
    }

    /** §19 — the immutable commercial record, sourced only from QuoteResult. */
    private function persistPricingSnapshot(Order $order, CheckoutSession $session, QuoteResult $quote, array $totals, int $deliveryFee): void
    {
        $snapshot = $quote->snapshot();

        OrderPricingSnapshot::query()->create([
            'order_id' => $order->id,
            'pricing_revision' => $quote->pricingRevision,
            'customer_group' => $snapshot['customer_group'] ?? null,
            'price_list_refs' => $this->collectRefs($quote->lines, 'price_list_code'),
            'promotion_refs' => $this->collectRefs($quote->lines, 'promotion_reference'),
            'coupon_refs' => $quote->coupon === null ? null : [$quote->coupon],
            'subtotal_minor' => (int) $totals['subtotal_minor'],
            'discount_minor' => (int) $totals['discount_minor'],
            'tax_minor' => (int) $totals['tax_minor'],
            'tax_breakdown' => $quote->tax,
            'delivery_fee_minor' => $deliveryFee,
            'rounding_minor' => 0,
            'total_minor' => (int) $totals['total_minor'],
            'currency' => $quote->currency,
            'lines_snapshot' => $snapshot['lines'] ?? $quote->lines,
            'calculated_at' => now(),
        ]);
    }

    /**
     * §20 — copy the delivery/contact details onto the order. A saved address is
     * snapshotted by value; a guest may supply an inline one. A courier order
     * without any address is refused rather than geo-fabricated (§12/§10).
     */
    private function persistAddress(Order $order, CheckoutSession $session, ?User $user, array $context, int $deliveryFee): void
    {
        // BUG-013: courier-ness resolves through the unified tariff model so the
        // address requirement always matches the quoted method.
        $isCourier = $this->tariffs->isCourier((string) $session->delivery_method);
        $saved = $session->customer_address_id !== null
            ? CustomerAddress::query()->whereKey($session->customer_address_id)->first()
            : null;
        $inline = $context['shipping_address'] ?? null;

        if ($isCourier && $saved === null && ! is_array($inline)) {
            throw new ApiException(422, 'DELIVERY_ADDRESS_REQUIRED', __('checkout.errors.DELIVERY_ADDRESS_REQUIRED'));
        }

        $region = (string) ($saved?->region ?? $inline['region'] ?? '');
        $city = (string) ($saved?->city ?? $inline['city'] ?? '');
        $street = (string) ($saved?->street ?? $inline['street'] ?? '');
        $building = (string) ($saved?->building ?? $inline['building'] ?? '');
        $apartment = (string) ($saved?->apartment ?? $inline['apartment'] ?? '');

        $addressLine = (string) ($saved?->address_line ?? trim($street.' '.$building.' '.$apartment));
        if ($addressLine === '') {
            $addressLine = $isCourier ? '' : 'store_pickup';
        }

        OrderAddress::query()->create([
            'order_id' => $order->id,
            'kind' => $isCourier ? 'shipping' : 'pickup',
            'recipient_name' => (string) ($saved?->recipient_name ?? $inline['recipient_name'] ?? $session->contact_name ?? ''),
            'phone' => (string) ($saved?->phone ?? $inline['phone'] ?? $session->contact_phone ?? ''),
            'email' => $session->contact_email,
            'country' => (string) ($saved?->country ?? $inline['country'] ?? 'AM'),
            'region' => $region,
            'city' => $city,
            'street' => $street !== '' ? $street : null,
            'building' => $building !== '' ? $building : null,
            'apartment' => $apartment !== '' ? $apartment : null,
            'postal_code' => (string) ($saved?->postal_code ?? $inline['postal_code'] ?? '') ?: null,
            'address_line' => $addressLine,
            'delivery_instructions' => (string) ($saved?->delivery_instructions ?? $inline['delivery_instructions'] ?? '') ?: null,
            'delivery_method' => $session->delivery_method,
            'delivery_quote' => is_array($session->delivery_snapshot)
                ? $session->delivery_snapshot + ['fee_minor' => $deliveryFee]
                : ['fee_minor' => $deliveryFee],
            // §12 — no server date engine: the promise is an explicit unavailable state.
            'promised_mode' => 'unavailable',
            'promised_min_date' => null,
            'promised_max_date' => null,
        ]);
    }

    private function initialDeliveryStatus(CheckoutSession $session): OrderDeliveryStatus
    {
        $courier = $this->tariffs->isCourier((string) $session->delivery_method);

        return $courier ? OrderDeliveryStatus::Scheduled : OrderDeliveryStatus::None;
    }

    /**
     * @return array<string,mixed>
     */
    private function commercialRefs(array $line): array
    {
        return array_values(array_filter([
            'price_list' => $line['price_list_code'] ?? null,
            'price_list_id' => $line['price_list_id'] ?? null,
            'promotion_id' => $line['promotion_id'] ?? null,
            'promotion_reference' => $line['promotion_reference'] ?? null,
            'tier' => $line['tier'] ?? null,
        ], fn ($v) => $v !== null));
    }

    /**
     * @return array<string,mixed>
     */
    private function attributeSnapshot(Product $product): array
    {
        // Snapshot only what the catalog actually holds; never fabricate attributes (§18).
        return $product->relationLoaded('attributeValues')
            ? $product->attributeValues->map(fn ($v): array => array_filter([
                'attribute' => $v->attribute_definition_id,
                'text' => $v->value_text,
                'number' => $v->value_number,
                'option' => $v->value_option_id,
            ], fn ($x) => $x !== null))->all()
            : [];
    }

    /**
     * @param  list<array<string,mixed>>  $lines
     * @return list<mixed>
     */
    private function collectRefs(array $lines, string $key): array
    {
        $out = [];
        foreach ($lines as $line) {
            if (($line[$key] ?? null) !== null) {
                $out[] = $line[$key];
            }
        }

        return array_values(array_unique($out));
    }

    private function scopeKey(CheckoutSession $session, ?User $user, ?string $guestToken): string
    {
        $principal = $user !== null ? 'u'.$user->id : 'g'.substr(hash('sha256', (string) $guestToken), 0, 16);

        return $principal.':c'.$session->id;
    }

    /**
     * A stable hash of the LOGICAL request so a reused key with a different intent
     * is a genuine conflict, while identical retries replay (§16).
     *
     * @param  array<string,mixed>  $context
     */
    private function fingerprint(CheckoutSession $session, array $context): string
    {
        $session->loadMissing('cart.items');
        $lines = [];
        foreach ($session->cart?->items ?? [] as $item) {
            $lines[] = $item->sellable_type.':'.$item->sellable_id.':'.rtrim(rtrim((string) $item->quantity, '0'), '.');
        }
        sort($lines);

        // Request identity only — no live totals, so a replay months later still matches.
        return hash('sha256', json_encode([
            'session' => $session->id,
            'lines' => $lines,
            'confirmed' => (bool) ($context['confirmed'] ?? false),
            'address' => $session->customer_address_id,
            'shipping' => isset($context['shipping_address']) ? md5((string) json_encode($context['shipping_address'])) : null,
        ], JSON_THROW_ON_ERROR));
    }

    /** @return list<string> */
    private function relations(): array
    {
        return ['items', 'addresses', 'pricingSnapshot', 'allocations', 'statusHistory'];
    }

    private function isStaff(User $user): bool
    {
        return array_intersect($user->roleNames(), ['admin', 'manager']) !== [];
    }
}
