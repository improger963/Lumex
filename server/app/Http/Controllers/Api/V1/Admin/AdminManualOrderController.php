<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Order\PlaceOrder;
use App\Enums\CartStatus;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\ManualOrderPlaceRequest;
use App\Http\Requests\ManualOrderQuoteRequest;
use App\Http\Resources\OrderResource;
use App\Models\Cart;
use App\Models\CheckoutSession;
use App\Models\Order;
use App\Models\User;
use App\Services\Cart\CartEngine;
use App\Services\Checkout\CheckoutEngine;
use App\Services\Pricing\QuoteResult;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Staff manual-order workspace (Backend V6 §35). A staff member builds an order
 * for a walk-in / phone customer through the SAME cart → checkout → PlaceOrder
 * pipeline the storefront uses, so pricing, stock fencing, coupon consumption and
 * the order ledger are identical to a self-service order — no second money path.
 *
 * Two rules shape this controller:
 *
 *   1. The operator's own identity is NEVER the customer. The cart is a dedicated
 *      guest cart (its own opaque token) so a manual order never pollutes the
 *      staff member's cart, and the customer is an explicit `customerId` (a User)
 *      or an anonymous contact block. The acting staff member is recorded as
 *      `created_by_staff_id`, separately from the customer (§36).
 *   2. The quote is a honest projection of the engines' answer. Money arrives in
 *      minor units and is divided at the edge; the promised delivery window is
 *      reported as `unavailable` by CheckoutEngine (§12) and is never fabricated
 *      here.
 */
final class AdminManualOrderController extends Controller
{
    public function __construct(
        private readonly CartEngine $cart,
        private readonly CheckoutEngine $checkout,
        private readonly PlaceOrder $placeOrder,
    ) {}

    /** POST /admin/orders/manual/quote — authoritative quotation for a manual order. */
    public function quote(ManualOrderQuoteRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);

        $guestToken = bin2hex(random_bytes(24));

        // A dedicated guest cart: the staff member's own cart is never touched.
        $cart = Cart::query()->create([
            'guest_token' => $guestToken,
            'status' => CartStatus::Active,
            'currency' => config('lumex.orders.currency', 'AMD'),
            'note' => $request->input('internalNote'),
            'expires_at' => now()->addDays((int) config('lumex.orders.guest_cart_ttl_days', 30)),
            'last_seen_at' => now(),
        ]);

        foreach ((array) $request->input('items', []) as $line) {
            $variantId = $line['variantId'] ?? null;
            $this->cart->addItem(
                $cart,
                $variantId !== null ? 'variant' : 'product',
                (int) ($variantId ?? $line['productId']),
                (string) $line['qty'],
            );
        }

        $customer = $this->resolveCustomer($request);

        $coupon = $request->input('couponCode');
        if (is_string($coupon) && trim($coupon) !== '') {
            // Reachable only with a customerId (the request enforces it); a coupon
            // is validated here and consumed atomically at placement (§25).
            $this->cart->setCoupon($cart, $coupon);
        }

        $session = $this->checkout->begin(null, $cart, $guestToken);
        $session = $this->checkout->update($session, [
            'contact_name' => $request->input('customer.name'),
            'contact_phone' => $request->input('customer.phone'),
            'contact_email' => $request->input('customer.email'),
            'delivery_method' => $request->input('shipping.method'),
            'payment_method' => $request->input('payment'),
        ], $customer);

        $out = $this->checkout->quote($session, $customer);

        return response()->json($this->quotePayload($session, $out));
    }

    /** POST /admin/orders/manual — the atomic, idempotent manual-order commit (§35). */
    public function place(ManualOrderPlaceRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);

        /** @var CheckoutSession $session */
        $session = CheckoutSession::query()
            ->where('uuid', (string) $request->input('session'))
            ->firstOrFail();

        // The session was minted as a guest cart for this manual order; ownership
        // is the guest token stored on it (the operator's identity is not involved).
        $this->checkout->assertOwnership($session, null, $session->guest_token);

        // §16 — an idempotent replay must return the original order even though the
        // session is already Placed. The up-front re-quote below throws ALREADY_PLACED
        // for a terminal session, so the completed order is short-circuited first.
        if ($session->placed_order_id !== null) {
            /** @var Order $order */
            $order = Order::query()->with(['items', 'addresses', 'statusHistory'])->findOrFail($session->placed_order_id);

            return $this->orderResponse($request, $order, replayed: true);
        }

        $customer = $this->resolveCustomer($request);

        // Re-quote at the real clock and fail closed when the reviewed numbers moved.
        $out = $this->checkout->quote($session, $customer);
        $fresh = $this->fingerprint($out);
        if (! hash_equals($fresh, (string) $request->input('expectedQuoteFingerprint'))) {
            throw new ApiException(409, 'QUOTE_STALE', __('checkout.errors.QUOTE_STALE'), $this->quotePayload($session, $out));
        }

        $result = $this->placeOrder->handle(
            $session,
            null,
            $session->guest_token,
            (string) $request->input('operationId'),
            $this->placementContext($request),
        );

        /** @var Order $order */
        $order = $result['order'];

        return $this->orderResponse($request, $order, replayed: (bool) $result['replayed']);
    }

    /**
     * The commit response envelope: the admin order projection, the replay flag and
     * the distinct product ids the caller refreshes over realtime. A replay returns
     * 200 with the original order; a fresh placement returns 201.
     */
    private function orderResponse(Request $request, Order $order, bool $replayed): JsonResponse
    {
        $order->loadMissing(['items', 'addresses', 'statusHistory']);

        $productIds = array_values(array_unique(array_map(
            static fn ($item): string => (string) $item->product_id,
            $order->items->all(),
        )));

        return response()->json([
            'value' => OrderResource::make($order, admin: true)->resolve($request),
            'replayed' => $replayed,
            'productIds' => $productIds,
        ], $replayed ? 200 : 201);
    }

    /**
     * The customer is an explicit association, never the operator. A missing
     * customerId means an anonymous contact block (the order still places, but no
     * coupon may ride it — the request enforces that).
     */
    private function resolveCustomer(Request $request): ?User
    {
        $id = $request->input('customerId');

        return $id === null ? null : User::query()->find((int) $id);
    }

    /**
     * @param  array{session: CheckoutSession, totals: array<string,mixed>, quote: QuoteResult}  $out
     * @return array<string,mixed>
     */
    private function quotePayload(CheckoutSession $session, array $out): array
    {
        $totals = $out['totals'];
        $quote = $out['quote'];
        $tax = $quote->tax;
        $coupon = $quote->coupon;

        return [
            'session' => $session->uuid,
            'fingerprint' => $this->fingerprint($out),
            'subtotal' => $this->major((int) $totals['subtotal_minor']),
            'discount' => $this->major((int) $totals['discount_minor']),
            'shippingCost' => $this->major((int) $totals['delivery_fee_minor']),
            'total' => $this->major((int) $totals['total_minor']),
            'vatRate' => (float) ($tax['rate'] ?? 0),
            'vatAmount' => $this->major((int) $tax['tax_minor']),
            'couponCode' => $coupon['code'] ?? null,
            'couponRejected' => ($coupon['valid'] ?? false) === false,
            // §12 — the promised window is an explicit unavailable state; the
            // delivery engine owns any future date, never this projection.
            'promisedMode' => 'unavailable',
        ];
    }

    /**
     * The placement context PlaceOrder consumes (§15-§20). The operator's identity
     * rides as `staff_id` (recorded as `created_by_staff_id`), never as the order's
     * customer; the reviewed contact block becomes the delivery address snapshot.
     */
    private function placementContext(Request $request): array
    {
        return [
            // The staff member confirmed the reviewed quote in the dialog; the
            // QUOTE_STALE guard above is the real staleness fence (§14/§35).
            'confirmed' => true,
            'source' => (string) ($request->input('source') ?? 'telephone'),
            'customer_note' => $request->input('internalNote'),
            'staff_id' => $request->user()?->id,
            'shipping_address' => [
                'recipient_name' => $request->input('customer.name'),
                'phone' => $request->input('customer.phone'),
                'country' => 'AM',
                'region' => (string) $request->input('shipping.region'),
                'city' => (string) $request->input('shipping.city'),
                'street' => (string) $request->input('shipping.address'),
            ],
        ];
    }

    /**
     * A stable handle for the reviewed quote, derived purely from the engines'
     * answer (pricing revision + the reviewed money lines). The session `version`
     * is deliberately excluded: it is an optimistic-lock counter that changes on
     * any contact/delivery touch, so folding it in would report a false QUOTE_STALE
     * between the quote and an unchanged commit. Because the quote and the commit
     * both derive the fingerprint from their own re-quote, a genuine price move
     * still trips the fence.
     *
     * @param  array{totals: array<string,mixed>}  $out
     */
    private function fingerprint(array $out): string
    {
        $totals = $out['totals'];

        return implode(':', [
            (int) $totals['pricing_revision'],
            (int) $totals['subtotal_minor'],
            (int) $totals['discount_minor'],
            (int) $totals['delivery_fee_minor'],
            (int) $totals['total_minor'],
        ]);
    }

    private function major(int $minor): float
    {
        return $minor / 100;
    }
}
