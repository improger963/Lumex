<?php

namespace App\Http\Resources;

use App\Models\CustomerAddress;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A saved customer address (Backend V6 §10/§34). Only ever rendered for its
 * owning account — the id is what checkout references, the rendering line is what
 * the UI shows. Orders copy these fields into immutable snapshots, so editing a
 * saved address never rewrites order history (§20).
 *
 * @mixin CustomerAddress
 */
final class CustomerAddressResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var CustomerAddress $a */
        $a = $this->resource;

        return [
            'id' => (string) $a->id,
            'label' => $a->label,
            'recipientName' => $a->recipient_name,
            'phone' => $a->phone,
            'country' => $a->country,
            'region' => $a->region,
            'city' => $a->city,
            'street' => $a->street,
            'building' => $a->building,
            'apartment' => $a->apartment,
            'postalCode' => $a->postal_code,
            'addressLine' => $a->address_line,
            'deliveryInstructions' => $a->delivery_instructions,
            'isDefault' => (bool) $a->is_default,
            'version' => (int) $a->version,
            'createdAt' => $a->created_at?->toIso8601String(),
            'updatedAt' => $a->updated_at?->toIso8601String(),
        ];
    }
}
