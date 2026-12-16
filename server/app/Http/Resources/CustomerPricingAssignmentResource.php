<?php

namespace App\Http\Resources;

use App\Models\CustomerPricingAssignment;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Customer pricing assignment projection (Backend V5 §08 / §29).
 *
 * The group is server-derived, never client-claimed (§08); revocation keeps the
 * row (history) with is_active=false, so both live and revoked assignments render
 * through this one resource. The linked user is only expanded when the caller is
 * authorized to see the customer (admin customerPricing capability).
 *
 * @mixin CustomerPricingAssignment
 */
final class CustomerPricingAssignmentResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var CustomerPricingAssignment $a */
        $a = $this->resource;

        return [
            'id' => (string) $a->id,
            'userId' => (string) $a->user_id,
            'group' => $a->group?->value,
            'groupLabel' => $a->group?->label(),
            'priceListId' => $a->price_list_id !== null ? (string) $a->price_list_id : null,
            'priceListCode' => $a->relationLoaded('priceList') ? $a->priceList?->code : null,
            'active' => (bool) $a->is_active,
            'assignedAt' => $a->assigned_at?->toIso8601String(),
            'expiresAt' => $a->expires_at?->toIso8601String(),
            'revokedAt' => $a->revoked_at?->toIso8601String(),
            'revocationReason' => $a->revocation_reason,
            'notes' => $a->notes,
            'version' => (int) $a->version,
        ];
    }
}
