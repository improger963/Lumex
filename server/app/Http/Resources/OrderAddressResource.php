<?php

namespace App\Http\Resources;

use App\Models\OrderAddress;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Immutable address snapshot copied at placement (Backend V6 §20). Editing the
 * source customer address never rewrites this row; post-placement amendments
 * create a new version through AmendOrder, not an in-place mutation of history.
 * The frozen delivery quote (§12) is included so the customer can see exactly
 * what was charged and promised — including the explicit "unavailable" promise
 * state, which is honest rather than a fabricated date.
 *
 * @mixin OrderAddress
 */
final class OrderAddressResource extends JsonResource
{
    public function __construct(OrderAddress $address, private readonly bool $admin = false)
    {
        parent::__construct($address);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var OrderAddress $a */
        $a = $this->resource;

        $out = [
            'id' => (string) $a->id,
            'kind' => $a->kind,
            'recipientName' => $a->recipient_name,
            'phone' => $a->phone,
            'email' => $a->email,
            'country' => $a->country,
            'region' => $a->region,
            'city' => $a->city,
            'street' => $a->street,
            'building' => $a->building,
            'apartment' => $a->apartment,
            'postalCode' => $a->postal_code,
            'addressLine' => $a->address_line,
            'deliveryInstructions' => $a->delivery_instructions,
            'deliveryMethod' => $a->delivery_method,
            'promisedMode' => $a->promised_mode,
            'promisedMinDate' => $a->promised_min_date?->toIso8601String(),
            'promisedMaxDate' => $a->promised_max_date?->toIso8601String(),
        ];

        if ($this->admin) {
            $out['deliveryQuote'] = $a->delivery_quote;
        }

        return $out;
    }
}
