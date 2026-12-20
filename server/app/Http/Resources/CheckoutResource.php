<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\CheckoutSession;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Checkout session view (Backend V6 §11-§14/§32). Renders the CheckoutEngine
 * quote payload. The delivery window is reported exactly as the engine framed it
 * — `promised_mode: unavailable` until the V7 delivery service exists; no date is
 * ever fabricated here (§12). Payment carries method metadata only: no card
 * data, no provider secrets, nothing processed (§13). Guest tokens never appear.
 *
 * @mixin array<string,mixed>
 */
final class CheckoutResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var array<string,mixed> $data */
        $data = $this->resource;
        /** @var CheckoutSession $session */
        $session = $data['session'];
        $totals = $data['totals'] ?? [];
        $delivery = $data['delivery'] ?? ($session->delivery_snapshot ?? []);
        $payment = $data['payment'] ?? ($session->payment_snapshot ?? []);

        return [
            'id' => (string) $session->uuid,
            'status' => $session->status->value,
            'currency' => $session->currency,
            'cart' => isset($data['cart']) ? CartResource::make($data['cart'])->resolve($request) : null,
            'contact' => [
                'name' => $session->contact_name,
                'phone' => $session->contact_phone,
                'email' => $session->contact_email,
            ],
            'delivery' => [
                'method' => $delivery['method'] ?? $session->delivery_method,
                'available' => (bool) ($delivery['available'] ?? false),
                'reason' => $delivery['reason'] ?? null,
                'courier' => (bool) ($delivery['courier'] ?? false),
                'fee' => $this->major((int) ($delivery['fee_minor'] ?? 0)),
                // BUG-013: which zone the fee was resolved for, and from which
                // source in the unified tariff model (settings_region, etc.).
                'region' => $delivery['region'] ?? null,
                'feeSource' => $delivery['fee_source'] ?? null,
                'freeByThreshold' => (bool) ($delivery['free_by_threshold'] ?? false),
                'freeByBenefit' => (bool) ($delivery['free_by_benefit'] ?? false),
                // §12 boundary: the promise belongs to the future delivery service.
                'promisedMode' => $delivery['promised_mode'] ?? 'unavailable',
                'promisedMin' => isset($delivery['promised_min']) ? $this->iso($delivery['promised_min']) : null,
                'promisedMax' => isset($delivery['promised_max']) ? $this->iso($delivery['promised_max']) : null,
            ],
            'payment' => [
                'method' => $payment['method'] ?? $session->payment_method,
                'available' => (bool) ($payment['available'] ?? false),
                'reason' => $payment['reason'] ?? null,
                'settlement' => $payment['settlement'] ?? null,
                'online' => (bool) ($payment['online'] ?? false),
            ],
            'customerAddressId' => $session->customer_address_id !== null ? (string) $session->customer_address_id : null,
            'address' => isset($data['address']) ? CustomerAddressResource::make($data['address'])->resolve($request) : null,
            'totals' => [
                'subtotal' => $this->major((int) ($totals['subtotal_minor'] ?? 0)),
                'discount' => $this->major((int) ($totals['discount_minor'] ?? 0)),
                'tax' => $this->major((int) ($totals['tax_minor'] ?? 0)),
                'deliveryFee' => $this->major((int) ($totals['delivery_fee_minor'] ?? 0)),
                'total' => $this->major((int) ($totals['total_minor'] ?? 0)),
                'currency' => $totals['currency'] ?? $session->currency,
                'pricingRevision' => $totals['pricing_revision'] ?? $session->quote_pricing_revision,
            ],
            'issues' => array_values($data['issues'] ?? []),
            'confirmationRequired' => (bool) ($data['confirmation_required'] ?? false),
            'expiresAt' => $session->expires_at?->toIso8601String(),
            'version' => (int) $session->version,
            'placedOrderId' => $session->placed_order_id !== null ? (string) $session->placed_order_id : null,
        ];
    }

    private function iso(mixed $value): ?string
    {
        return $value === null ? null : (string) $value;
    }
}
