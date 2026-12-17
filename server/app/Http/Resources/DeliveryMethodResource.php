<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsLocalized;
use App\Models\DeliveryMethod;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Delivery method projection (V7 §18-§20). Only configured methods are ever
 * listed; nothing about coverage, prices or schedules is inferred (§18).
 *
 * @mixin DeliveryMethod
 */
final class DeliveryMethodResource extends JsonResource
{
    use FormatsLocalized;

    public function __construct(
        DeliveryMethod $resource,
        private readonly bool $admin = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var DeliveryMethod $m */
        $m = $this->resource;
        $locale = app()->getLocale() ?: 'hy';

        $payload = [
            'id' => (string) $m->id,
            'code' => $m->code,
            'kind' => $m->kind,
            'name' => $this->localized($locale === 'ru' ? $m->name_ru : $m->name_hy, $locale),
            'description' => $this->localized($locale === 'ru' ? $m->description_ru : $m->description_hy, $locale),
            'minOrderMinor' => $m->min_order_minor,
            'maxWeightKg' => $m->max_weight_kg !== null ? (float) $m->max_weight_kg : null,
            'leadTimeDays' => $m->lead_time_days,
            'isActive' => (bool) $m->is_active,
            'displayOrder' => (int) $m->display_order,
        ];

        if ($this->admin) {
            $payload['compatiblePaymentMethods'] = $m->compatible_payment_methods ?? [];
            $payload['maxDimensionsCm'] = $m->max_dimensions_cm;
        }

        return $payload;
    }
}
