<?php

namespace App\Http\Resources;

use App\Models\DeliveryQuote;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Delivery quotation projection (V7 §21-§24). The server owns the authoritative
 * fee, zone and promised window; the promised mode is explicit — an unavailable
 * quote carries its reason and NEVER a fabricated fee or date (§21/§23).
 *
 * @mixin DeliveryQuote
 */
final class DeliveryQuoteResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var DeliveryQuote $q */
        $q = $this->resource;

        return [
            'id' => (string) $q->id,
            'uuid' => $q->uuid,
            'deliveryMethodId' => (string) $q->delivery_method_id,
            'deliveryZoneId' => $q->delivery_zone_id !== null ? (string) $q->delivery_zone_id : null,
            'feeMinor' => $q->fee_minor,
            'freeByThreshold' => (bool) $q->free_by_threshold,
            'freeByBenefit' => (bool) $q->free_by_benefit,
            'promisedMinDate' => $q->promised_min_date?->toIso8601String(),
            'promisedMaxDate' => $q->promised_max_date?->toIso8601String(),
            'promisedMode' => $q->promised_mode,
            'restrictions' => $q->restrictions,
            'revision' => (int) $q->revision,
            'expiresAt' => $q->expires_at?->toIso8601String(),
            'createdAt' => $q->created_at?->toIso8601String(),
        ];
    }
}
