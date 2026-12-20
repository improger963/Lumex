<?php

namespace App\Http\Requests;

use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Saves the store settings document (real-backend parity tranche).
 *
 * The document is wide on purpose — it is the storefront's identity, contact,
 * delivery, payment-availability and commercial-knob record — so every key the
 * admin form owns is declared here. Two rules follow from that:
 *
 *   1. an unknown key is refused with 422 rather than dropped, because a silently
 *      discarded knob would look like a saved setting that never took effect;
 *   2. bounds are checked here, but normalization (clamping, the finance block
 *      rebuild, the VAT mirror) belongs to StoreSettingsService — one authority,
 *      never two (§4).
 *
 * `defaultMarkupPercent` is a cost input: admin-only, 0-500, and refused rather
 * than clamped, matching the INVALID_MARKUP code the storefront already handles.
 */
final class UpdateStoreSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('settings') ?? false;
    }

    /**
     * @return list<string>
     */
    public function allowedKeys(): array
    {
        return [
            'storeName', 'tagline', 'contactPhone', 'contactEmail', 'address', 'workingHours',
            'regions', 'shippingMethods', 'pickupEnabled', 'enabledPaymentMethods', 'freeShippingThreshold',
            'defaultLowStockThreshold', 'vatRate', 'socialLinks', 'communication',
            'defaultMarkupPercent', 'wholesaleDiscountPercent', 'vipDiscountPercent',
            'volumeTiers', 'wholesaleMinOrderValue', 'delivery', 'finance', 'expectedVersion',
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $localized = ['sometimes', 'array'];

        // BUG-010: social profiles are absolute http(s) links. The storefront
        // refuses to render anything else, so an unsafe value (javascript:,
        // data:, a bare hostname) is rejected at the edge instead of being
        // stored and silently hidden. Empty or null still passes: the owner
        // clearing a platform is a legitimate save.
        $socialUrl = ['sometimes', 'nullable', 'string', 'max:2048', 'regex:/^(https?:\/\/[^\s]+)?$/'];

        return [
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
            'contactPhone' => ['sometimes', 'string', 'max:60'],
            'contactEmail' => ['sometimes', 'string', 'email:rfc', 'max:190'],
            'freeShippingThreshold' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'defaultLowStockThreshold' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000'],
            'defaultMarkupPercent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:500'],
            'vatRate' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
            'wholesaleDiscountPercent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
            'vipDiscountPercent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
            'wholesaleMinOrderValue' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'storeName' => $localized,
            'tagline' => $localized,
            'address' => $localized,
            'workingHours' => $localized,
            'socialLinks' => ['sometimes', 'array'],
            'socialLinks.instagram' => $socialUrl,
            'socialLinks.facebook' => $socialUrl,
            'socialLinks.telegram' => $socialUrl,
            'communication' => ['sometimes', 'array'],
            'shippingMethods' => ['sometimes', 'array'],
            'pickupEnabled' => ['sometimes', 'boolean'],
            'delivery' => ['sometimes', 'array'],
            'finance' => ['sometimes', 'array'],
            'regions' => ['sometimes', 'array'],
            'regions.*' => ['array'],
            'regions.*.id' => ['required_with:regions', 'string', 'max:64', 'distinct'],
            'regions.*.name' => ['required_with:regions', 'array'],
            'regions.*.shippingCost' => ['required_with:regions', 'numeric', 'min:0'],
            'regions.*.freeAbove' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'regions.*.name.hy' => ['required_with:pickupEnabled', 'string', 'max:190'],
            'regions.*.name.ru' => ['required_with:pickupEnabled', 'string', 'max:190'],
            'regions.*.enabled' => ['required_with:pickupEnabled', 'boolean'],
            'regions.*.methodId' => ['sometimes', 'in:yerevan_courier,regions_courier'],
            'regions.*.transitDays' => ['required_with:pickupEnabled', 'array'],
            'regions.*.transitDays.min' => ['required_with:regions.*.transitDays', 'integer', 'min:0', 'max:365'],
            'regions.*.transitDays.max' => ['required_with:regions.*.transitDays', 'integer', 'min:0', 'max:365', 'gte:regions.*.transitDays.min'],
            'enabledPaymentMethods' => ['sometimes', 'array'],
            'enabledPaymentMethods.*' => ['string', 'max:64'],
            'volumeTiers' => ['sometimes', 'array'],
            'volumeTiers.*.minQty' => ['required_with:volumeTiers', 'integer', 'min:1'],
            'volumeTiers.*.percent' => ['required_with:volumeTiers', 'numeric', 'min:0', 'max:100'],
        ];
    }

    /**
     * Rejects keys the document does not have. Silently trimming an unlisted knob
     * would report a successful save for a setting that never took effect, so the
     * refusal is explicit instead.
     *
     * @param  Validator  $validator
     */
    public function withValidator($validator): void
    {
        $validator->after(function ($validator): void {
            $unknown = array_values(array_diff(array_keys($this->all()), $this->allowedKeys()));

            if ($this->has('pickupEnabled')) {
                foreach (['shippingMethods', 'freeShippingThreshold'] as $legacy) {
                    if ($this->has($legacy)) {
                        $validator->errors()->add($legacy, 'Edit delivery zones instead of legacy tariffs.');
                    }
                }
                $zones = $this->input('regions', []);
                foreach (is_array($zones) ? $zones : [] as $index => $zone) {
                    if (! is_array($zone) || ! is_numeric($zone['freeAbove'] ?? null)) {
                        $validator->errors()->add("regions.$index.freeAbove", 'An explicit threshold is required; 0 disables free shipping.');
                    }
                }
            }

            if ($unknown !== []) {
                $validator->errors()->add('settings', 'Unknown settings key: '.implode(', ', $unknown));
            }
        });
    }

    /**
     * The document to persist. Deliberately the input rather than validated(): the
     * rules above bound the known keys, and allowedKeys() rejects anything else, so
     * a legitimate nested shape is never silently trimmed (§4: no lost settings).
     *
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $payload = $this->all();
        unset($payload['expectedVersion']);

        return $payload;
    }

    public function expectedVersion(): ?int
    {
        $raw = $this->input('expectedVersion');

        return $raw === null ? null : (int) $raw;
    }
}
