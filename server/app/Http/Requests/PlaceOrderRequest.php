<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Place the order (Backend V6 §15-§17). The Idempotency-Key header is mandatory
 * (§16): replays return the original order instead of creating a second one.
 * `confirmed` is the explicit shopper acknowledgement that a materially changed
 * quotation (§14) is acceptable — placement never silently charges a new total.
 * An inline shipping address is only meaningful for guests; customers pick a
 * saved address in checkout. No amount, price or discount may ever be posted.
 */
final class PlaceOrderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            // Presence itself is enforced by PlaceOrder so the client gets the
            // contract's IDEMPOTENCY_REQUIRED code, not a generic 422 (§16).
            'idempotencyKey' => ['sometimes', 'nullable', 'string', 'min:8', 'max:128', 'regex:/^[A-Za-z0-9._:-]+$/'],
            'confirmed' => ['sometimes', 'boolean'],
            'source' => ['sometimes', 'string', 'max:24'],
            'customerNote' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'visitorId' => ['sometimes', 'nullable', 'string', 'max:64'],
            'shippingAddress' => ['sometimes', 'array'],
            'shippingAddress.recipientName' => ['required_with:shippingAddress', 'string', 'max:160'],
            'shippingAddress.phone' => ['required_with:shippingAddress', 'string', 'max:40'],
            'shippingAddress.country' => ['sometimes', 'string', 'size:2'],
            'shippingAddress.region' => ['required_with:shippingAddress', 'string', 'max:120'],
            'shippingAddress.city' => ['required_with:shippingAddress', 'string', 'max:120'],
            'shippingAddress.street' => ['sometimes', 'nullable', 'string', 'max:200'],
            'shippingAddress.building' => ['sometimes', 'nullable', 'string', 'max:40'],
            'shippingAddress.apartment' => ['sometimes', 'nullable', 'string', 'max:40'],
            'shippingAddress.postalCode' => ['sometimes', 'nullable', 'string', 'max:16'],
            'shippingAddress.deliveryInstructions' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }

    /** Normalize the header-carried idempotency key into the validated payload. */
    protected function prepareForValidation(): void
    {
        if (! $this->has('idempotencyKey')) {
            $header = (string) $this->header('Idempotency-Key', '');
            if ($header !== '') {
                $this->merge(['idempotencyKey' => $header]);
            }
        }
    }

    /**
     * Context array for PlaceOrder::handle (§15). camelCase boundary → the
     * snake_case keys the Action snapshots (§20).
     *
     * @return array<string, mixed>
     */
    public function placementContext(): array
    {
        $inline = $this->input('shippingAddress');

        return [
            'confirmed' => (bool) $this->input('confirmed', false),
            'source' => (string) $this->input('source', 'website'),
            'customer_note' => $this->input('customerNote'),
            'visitor_id' => $this->input('visitorId'),
            'shipping_address' => is_array($inline) ? [
                'recipient_name' => $inline['recipientName'] ?? null,
                'phone' => $inline['phone'] ?? null,
                'country' => $inline['country'] ?? 'AM',
                'region' => $inline['region'] ?? '',
                'city' => $inline['city'] ?? '',
                'street' => $inline['street'] ?? null,
                'building' => $inline['building'] ?? null,
                'apartment' => $inline['apartment'] ?? null,
                'postal_code' => $inline['postalCode'] ?? null,
                'delivery_instructions' => $inline['deliveryInstructions'] ?? null,
            ] : null,
        ];
    }
}
