<?php

namespace App\Http\Resources;

use App\Models\Warehouse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Warehouse projection (V4 §14). Names/addresses are plain staff strings, not
 * storefront translations. Cost and balance truth are never embedded here —
 * the admin list hydrates them through dedicated endpoints.
 *
 * @mixin Warehouse
 */
final class WarehouseResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var Warehouse $w */
        $w = $this->resource;

        return [
            'id' => (string) $w->id,
            'code' => $w->code,
            'name' => $w->name,
            'address' => $w->address,
            'phone' => $w->phone,
            'email' => $w->email,
            'notes' => $w->notes,
            'isActive' => (bool) $w->is_active,
            'isDefault' => (bool) $w->is_default,
            'version' => (int) $w->version,
            'createdAt' => $w->created_at?->toIso8601String(),
            'updatedAt' => $w->updated_at?->toIso8601String(),
        ];
    }
}
