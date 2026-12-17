<?php

namespace App\Actions\Delivery;

use App\Models\CheckoutSession;
use App\Models\DeliveryMethod;
use App\Models\DeliveryQuote;
use App\Models\Order;
use App\Services\Delivery\DeliveryEngine;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * V7 Create/refresh delivery quotation (§23/§24).
 * Authoritative server-side quotation: fee, zone, promised window, revision.
 * Frontend-submitted fees are never trusted (§23); dates are never fabricated.
 */
class CreateDeliveryQuote
{
    public function __construct(
        protected DeliveryEngine $deliveryEngine
    ) {}

    /**
     * Quote delivery for an order (post-placement or checkout preview).
     *
     * @return array{quote: DeliveryQuote, available: bool, reason: ?string}
     */
    public function handle(Order $order, DeliveryMethod $method, array $address): array
    {
        $eligibility = $this->deliveryEngine->validateEligibility($method, $order->total_minor);

        if (! $eligibility['eligible']) {
            return ['quote' => $this->unavailableQuote($order, $method, $eligibility['reason']), 'available' => false, 'reason' => $eligibility['reason']];
        }

        $zone = $this->deliveryEngine->matchZone($method, $address);

        if ($method->kind !== 'pickup' && $zone === null) {
            // Address outside configured coverage — explicit unavailable (§20).
            return ['quote' => $this->unavailableQuote($order, $method, 'zone_not_configured'), 'available' => false, 'reason' => 'zone_not_configured'];
        }

        $quote = $this->deliveryEngine->createQuote($method, $zone, $order->total_minor);

        Log::info('Delivery quote created', [
            'order_id' => $order->id,
            'quote_id' => $quote->id,
            'method' => $method->code,
            'fee_minor' => $quote->fee_minor,
        ]);

        return ['quote' => $quote, 'available' => true, 'reason' => null];
    }

    /**
     * Quote delivery against a checkout session before placement (§24).
     *
     * @return array{quote: DeliveryQuote, available: bool, reason: ?string}
     */
    public function forSession(CheckoutSession $session, DeliveryMethod $method, array $address): array
    {
        $order = $session->placed_order_id !== null
            ? Order::find($session->placed_order_id)
            : Order::query()->where('checkout_session_id', $session->id)->first();

        if ($order === null) {
            throw new RuntimeException('session_without_order');
        }

        return $this->handle($order, $method, $address);
    }

    /**
     * Persist an explicit unavailable quote so checkout can surface the reason
     * without fabricating a fee or date (§21/§23).
     */
    protected function unavailableQuote(Order $order, DeliveryMethod $method, ?string $reason): DeliveryQuote
    {
        $quote = DeliveryQuote::create([
            'checkout_session_id' => null,
            'delivery_method_id' => $method->id,
            'delivery_zone_id' => null,
            'fee_minor' => 0,
            'free_by_threshold' => false,
            'free_by_benefit' => false,
            'promised_min_date' => null,
            'promised_max_date' => null,
            'promised_mode' => 'unavailable',
            'restrictions' => ['unavailable_reason' => $reason ?? 'unknown'],
            'revision' => 1,
            'expires_at' => now()->addHours((int) config('lumex.delivery.quote_ttl_hours', 24)),
        ]);

        Log::info('Delivery quote unavailable', [
            'order_id' => $order->id,
            'method' => $method->code,
            'reason' => $reason,
        ]);

        return $quote;
    }
}
