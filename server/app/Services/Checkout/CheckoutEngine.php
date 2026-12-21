<?php

namespace App\Services\Checkout;

use App\Enums\CheckoutStatus;
use App\Exceptions\ApiException;
use App\Models\Cart;
use App\Models\CheckoutSession;
use App\Models\CustomerAddress;
use App\Models\User;
use App\Services\Cart\CartEngine;
use App\Services\Delivery\DeliveryTariffResolver;
use App\Services\Payments\PaymentMethodResolver;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\QuoteResult;
use Illuminate\Support\Str;

/**
 * THE authoritative checkout engine (Backend V6 §11-§14).
 *
 * One centralized place that owns the checkout lifecycle, re-derives every
 * commercial number through PricingEngine (never trusts a browser total),
 * and frames the two integration boundaries this phase must not cross:
 *
 *   • Delivery (§12/BUG-013): the authoritative tariff now comes from the
 *     settings document through DeliveryTariffResolver — the same source the
 *     storefront quotes from — with the config catalogue as a documented
 *     fallback. The promised DATE window still has no server engine here and
 *     is returned as an explicit unavailable promise. A fee is only ever the
 *     configured tariff (0 for pickup, 0 over the free-shipping threshold, or
 *     0 when a free-shipping benefit applies) — never invented.
 *   • Payment (§13): only operationally supported methods (cash / POS on
 *     delivery / bank transfer, settled by reconciliation) may be selected in
 *     V6. Online providers are configured but reported unavailable; no payment
 *     is ever processed and no provider is contacted.
 *
 * The session persists contact + selections + the last authoritative quote so a
 * reload never loses state; placement (§15) re-runs this quotation and compares
 * revisions so terms can never silently change under the customer (§14).
 */
final class CheckoutEngine
{
    public function __construct(
        private readonly CartEngine $cart,
        private readonly PricingEngine $pricing,
        private readonly DeliveryTariffResolver $tariffs,
        private readonly PaymentMethodResolver $paymentMethods,
    ) {}

    /**
     * Begin (or resume) a live checkout for the caller's cart (§11). Guests are
     * bound by an opaque token; customers by identity. Reuses the open session
     * so repeated calls never spawn parallel checkouts for one cart.
     */
    public function begin(?User $user, Cart $cart, ?string $guestToken): CheckoutSession
    {
        $existing = CheckoutSession::query()
            ->where('cart_id', $cart->id)
            ->whereIn('status', [CheckoutStatus::Open, CheckoutStatus::Quoted, CheckoutStatus::AwaitingConfirmation])
            ->latest('id')
            ->first();

        if ($existing !== null && ! $this->isExpired($existing)) {
            $this->assertOwnership($existing, $user, $guestToken);

            return $existing;
        }

        if ($user === null && ! config('lumex.orders.guest_checkout', true)) {
            throw new ApiException(403, 'GUEST_NOT_ALLOWED', __('checkout.errors.GUEST_NOT_ALLOWED'));
        }

        return CheckoutSession::query()->create([
            'uuid' => (string) Str::uuid(),
            'cart_id' => $cart->id,
            'user_id' => $user?->id,
            'guest_token' => $user === null ? $guestToken : null,
            'status' => CheckoutStatus::Open,
            'currency' => config('lumex.orders.currency', 'AMD'),
            'contact_name' => $user?->name,
            'contact_phone' => $user?->phone,
            'contact_email' => $user?->email,
            'expires_at' => now()->addSeconds((int) config('lumex.orders.checkout_ttl', 1800)),
        ]);
    }

    /** Ownership: a customer session is theirs; a guest session its token (§11/§36). */
    public function assertOwnership(CheckoutSession $session, ?User $user, ?string $guestToken): void
    {
        if ($user !== null) {
            if ($session->user_id !== $user->id) {
                throw new ApiException(403, 'FORBIDDEN', __('checkout.errors.FORBIDDEN'));
            }

            return;
        }

        if ($guestToken === null || ! hash_equals((string) $session->guest_token, $guestToken)) {
            throw new ApiException(403, 'FORBIDDEN', __('checkout.errors.FORBIDDEN'));
        }
    }

    /**
     * Update contact / delivery / payment / address selections (§11). Every
     * referenced entity is re-validated server-side; nothing is trusted from the
     * client. Touching a selection invalidates a prior quote (status → Open).
     *
     * @param  array<string,mixed>  $input
     */
    public function update(CheckoutSession $session, array $input, ?User $user): CheckoutSession
    {
        $this->assertLive($session);

        $touchedSelection = false;

        foreach (['contact_name', 'contact_phone', 'contact_email'] as $f) {
            if (array_key_exists($f, $input)) {
                $session->$f = $input[$f];
            }
        }

        if (array_key_exists('delivery_method', $input) && $input['delivery_method'] !== null) {
            $method = (string) $input['delivery_method'];
            if (! $this->isDeliveryConfigured($method, $input['delivery_region'] ?? $session->delivery_region)) {
                throw new ApiException(422, 'DELIVERY_METHOD_INVALID', __('checkout.errors.DELIVERY_METHOD_INVALID'));
            }
            $session->delivery_method = $method;
            $touchedSelection = true;
        }

        // BUG-013: the zone the shopper picked. Stored with the selection so the
        // quotation can apply the same zone tariff the storefront displays.
        if (array_key_exists('delivery_region', $input)) {
            $region = $input['delivery_region'];
            $session->delivery_region = $region === null || $region === '' ? null : (string) $region;
            $touchedSelection = true;
        }

        if (array_key_exists('payment_method', $input) && $input['payment_method'] !== null) {
            $method = (string) $input['payment_method'];
            if (! $this->isPaymentConfigured($method)) {
                throw new ApiException(422, 'PAYMENT_METHOD_INVALID', __('checkout.errors.PAYMENT_METHOD_INVALID'));
            }
            $session->payment_method = $method;
            $touchedSelection = true;
        }

        if (array_key_exists('customer_address_id', $input)) {
            $id = $input['customer_address_id'];
            if ($id === null) {
                $session->customer_address_id = null;
            } else {
                $session->customer_address_id = $this->resolveAddress($user, (int) $id)->id;
            }
            $touchedSelection = true;
        }

        if ($touchedSelection && $session->status === CheckoutStatus::Quoted) {
            $session->status = CheckoutStatus::Open;
            $session->quote_snapshot = null;
            $session->quote_pricing_revision = null;
        }

        $session->save();
        $this->bumpVersion($session);

        return $session;
    }

    /**
     * Authoritative quotation (§09/§14). Re-runs PricingEngine against the cart
     * and frames the delivery + payment lines. The stored snapshot is a cache;
     * placement re-quotes and compares revisions.
     *
     * @return array{session: CheckoutSession, quote: QuoteResult, delivery: array<string,mixed>, payment: array<string,mixed>, totals: array<string,mixed>, issues: list<array<string,mixed>>, confirmation_required: bool}
     */
    public function quote(CheckoutSession $session, ?User $user, bool $persist = true): array
    {
        $this->assertLive($session);

        $cart = $session->cart ?? Cart::query()->findOrFail($session->cart_id);
        $result = $this->cart->quote($cart, $user);
        $quote = $result['quote'];

        if ($quote === null) {
            // Cart has no priceable line: empty or all-unpriced (§06/§14).
            throw new ApiException(422, 'CART_EMPTY', __('checkout.errors.CART_EMPTY'));
        }

        $delivery = $this->quoteDelivery($session, $quote);
        $payment = $this->quotePayment($session);

        $deliveryFee = $delivery['available'] ? $delivery['fee_minor'] : 0;
        $totalMinor = $quote->totalMinor + $deliveryFee;

        $totals = [
            'subtotal_minor' => $quote->subtotalMinor,
            'discount_minor' => $quote->discountMinor,
            'tax_minor' => $quote->tax['tax_minor'],
            'delivery_fee_minor' => $deliveryFee,
            'total_minor' => $totalMinor,
            'currency' => $quote->currency,
            'pricing_revision' => $quote->pricingRevision,
        ];

        $min = (int) config('lumex.orders.min_order_minor', 0);
        if ($min > 0 && $quote->subtotalMinor - $quote->discountMinor < $min) {
            throw new ApiException(422, 'BELOW_MINIMUM', __('checkout.errors.BELOW_MINIMUM'));
        }

        $confirmationRequired = $this->isMateriallyChanged($session, $quote, $deliveryFee);

        if ($persist) {
            $session->forceFill([
                'quote_snapshot' => $this->snapshot($quote, $totals),
                'quote_pricing_revision' => $quote->pricingRevision,
                'delivery_snapshot' => $delivery,
                'payment_snapshot' => $payment,
                'status' => $confirmationRequired ? CheckoutStatus::AwaitingConfirmation : CheckoutStatus::Quoted,
                'expires_at' => now()->addSeconds((int) config('lumex.orders.checkout_ttl', 1800)),
            ])->save();
        }

        return [
            'session' => $session,
            'quote' => $quote,
            'delivery' => $delivery,
            'payment' => $payment,
            'totals' => $totals,
            'issues' => $result['issues'],
            'confirmation_required' => $confirmationRequired,
        ];
    }

    /**
     * §14 final validation: re-derive everything at the real clock and surface a
     * material-change verdict so placement can require re-confirmation instead of
     * silently charging a different amount.
     *
     * @return array{quote: QuoteResult, totals: array<string,mixed>, confirmation_required: bool}
     */
    public function finalValidation(CheckoutSession $session, ?User $user): array
    {
        $out = $this->quote($session, $user, persist: true);
        if ($session->delivery_method !== null && ! ($out['delivery']['available'] ?? false)) {
            throw new ApiException(422, 'DELIVERY_METHOD_INVALID', __('checkout.errors.DELIVERY_METHOD_INVALID'));
        }

        return [
            'quote' => $out['quote'],
            'totals' => $out['totals'],
            'confirmation_required' => $out['confirmation_required'],
        ];
    }

    /** @return array<string,mixed> the delivery line for the selected method (§12/BUG-013) */
    private function quoteDelivery(CheckoutSession $session, QuoteResult $quote): array
    {
        $method = $session->delivery_method;

        if ($method === null || ! $this->isDeliveryConfigured($method, $session->delivery_region)) {
            return ['method' => $method, 'available' => false, 'reason' => 'DELIVERY_METHOD_INVALID', 'fee_minor' => 0, 'promised_mode' => 'unavailable'];
        }

        // BUG-013: one tariff model — the settings document (zone override →
        // method default → global threshold) with the config catalogue only as
        // fallback. The region makes the charge zone-aware like the storefront.
        $tariff = $this->tariffs->forMethod($method, $session->delivery_region);
        $goodsNet = $quote->subtotalMinor - $quote->discountMinor;

        // A configured free-shipping benefit (coupon or cart promotion) zeroes
        // the line; V5 deliberately deferred this to V6 delivery costing.
        $freeByBenefit = $this->hasFreeShippingBenefit($quote);

        $fee = (int) $tariff['fee_minor'];
        $freeAbove = (int) $tariff['free_above_minor'];

        if (! $tariff['courier'] || $freeByBenefit || ($freeAbove > 0 && $goodsNet >= $freeAbove)) {
            $fee = 0;
        }

        return [
            'method' => $method,
            'available' => true,
            'courier' => (bool) $tariff['courier'],
            'region' => $session->delivery_region,
            'fee_minor' => $fee,
            'fee_source' => (string) $tariff['fee_source'],
            'free_by_threshold' => $fee === 0 && ! $freeByBenefit && (bool) $tariff['courier'],
            'free_by_benefit' => $freeByBenefit,
            // §12: no server date engine — the promised window is an explicit
            // unavailable state, never a fabricated date (V7 delivery boundary).
            'promised_mode' => 'unavailable',
            'promised_min' => null,
            'promised_max' => null,
        ];
    }

    /** @return array<string,mixed> the payment boundary for the selected method (§13) */
    private function quotePayment(CheckoutSession $session): array
    {
        $method = $session->payment_method;

        if ($method === null || ! $this->isPaymentConfigured($method)) {
            return ['method' => $method, 'available' => false, 'reason' => 'PAYMENT_METHOD_INVALID'];
        }

        $cfg = (array) config("lumex.orders.payment_methods.$method");
        $online = (bool) ($cfg['online'] ?? false);

        // §13: online providers cannot be processed or faked in V6.
        if ($online) {
            return ['method' => $method, 'available' => false, 'reason' => 'PAYMENT_ONLINE_UNAVAILABLE', 'online' => true];
        }

        return ['method' => $method, 'available' => true, 'online' => false, 'settlement' => 'reconciliation'];
    }

    /** True when a valid free-shipping coupon or cart promotion applies (§12). */
    private function hasFreeShippingBenefit(QuoteResult $quote): bool
    {
        if (($quote->coupon['valid'] ?? false) && ($quote->coupon['benefit_type'] ?? null) === 'free_shipping') {
            return true;
        }

        foreach ($quote->appliedCart as $applied) {
            if (($applied['benefit_type'] ?? null) === 'free_shipping') {
                return true;
            }
        }

        return false;
    }

    /**
     * A quote differing from the last stored one — by revision, payable total or
     * delivery fee — is a MATERIAL change requiring explicit confirmation (§14).
     * Within tolerance (bps of the prior total) it is silently re-quoted.
     */
    private function isMateriallyChanged(CheckoutSession $session, QuoteResult $quote, int $deliveryFee): bool
    {
        $prev = $session->quote_snapshot;

        if (! is_array($prev) || $prev === []) {
            return false;
        }

        $prevRevision = (int) ($prev['pricing_revision'] ?? 0);
        $prevTotal = (int) ($prev['total_minor'] ?? 0);

        if ($prevRevision !== $quote->pricingRevision) {
            return true;
        }

        $newTotal = $quote->totalMinor + $deliveryFee;

        if ($newTotal === $prevTotal) {
            return false;
        }

        $bps = (int) config('lumex.orders.material_change_bps', 0);
        $tolerance = intdiv($prevTotal * $bps, 10_000);

        return abs($newTotal - $prevTotal) > $tolerance;
    }

    /** @param  array<string,mixed>  $totals */
    private function snapshot(QuoteResult $quote, array $totals): array
    {
        return $quote->snapshot() + $totals;
    }

    private function resolveAddress(?User $user, int $addressId): CustomerAddress
    {
        $address = CustomerAddress::query()->where('id', $addressId)->first();

        if ($address === null) {
            throw new ApiException(404, 'ADDRESS_NOT_FOUND', __('checkout.errors.ADDRESS_NOT_FOUND'));
        }

        if ($user === null || (int) $address->user_id !== (int) $user->id) {
            // A saved address is private to its owner; guests never reference one (§10).
            throw new ApiException(403, 'ADDRESS_FORBIDDEN', __('checkout.errors.ADDRESS_FORBIDDEN'));
        }

        return $address;
    }

    private function isDeliveryConfigured(string $method, ?string $regionId = null): bool
    {
        // BUG-013: availability is owner-managed in the settings document; the
        // config catalogue is only the fallback for methods it never heard of.
        return $this->tariffs->isEnabled($method, $regionId);
    }

    private function isPaymentConfigured(string $method): bool
    {
        // The owner-managed settings document decides which methods are
        // OFFERED (the storefront renders exactly that list); the env catalogue
        // is only the fallback for a document that does not manage payment
        // methods at all — the delivery twin of this rule is
        // DeliveryTariffResolver::isEnabled().
        return $this->paymentMethods->isEnabled($method);
    }

    private function assertLive(CheckoutSession $session): void
    {
        if ($session->status === CheckoutStatus::Placed) {
            throw new ApiException(409, 'ALREADY_PLACED', __('checkout.errors.ALREADY_PLACED'));
        }

        if ($this->isExpired($session) || $session->status === CheckoutStatus::Expired) {
            $session->forceFill(['status' => CheckoutStatus::Expired])->save();

            throw new ApiException(410, 'CHECKOUT_EXPIRED', __('checkout.errors.CHECKOUT_EXPIRED'));
        }
    }

    private function isExpired(CheckoutSession $session): bool
    {
        return $session->expires_at !== null && $session->expires_at->isPast();
    }

    private function bumpVersion(CheckoutSession $session): void
    {
        $session->newQueryWithoutScopes()
            ->whereKey($session->getKey())
            ->increment('version');
    }
}
