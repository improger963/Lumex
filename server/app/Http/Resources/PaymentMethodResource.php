<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsLocalized;
use App\Models\PaymentMethod;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Payment method projection (V7 §08). Only operationally available methods are
 * ever listed (engine-filtered). Internal configuration refs are structurally
 * absent; the customer projection never exposes provider secrets (§10/§11).
 *
 * @mixin PaymentMethod
 */
final class PaymentMethodResource extends JsonResource
{
    use FormatsLocalized;

    public function __construct(
        PaymentMethod $resource,
        private readonly bool $admin = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var PaymentMethod $m */
        $m = $this->resource;
        $locale = app()->getLocale() ?: 'hy';

        return [
            'id' => (string) $m->id,
            'code' => $m->code,
            'kind' => $m->kind,
            'name' => $this->localized($locale === 'ru' ? $m->name_ru : $m->name_hy, $locale),
            'instructions' => $this->localized($locale === 'ru' ? $m->instructions_ru : $m->instructions_hy, $locale),
            'isOnline' => $m->isOnline(),
            'minAmountMinor' => $m->min_amount_minor,
            'maxAmountMinor' => $m->max_amount_minor,
            'currencies' => $m->currencies ?? [],
            'compatibleDeliveryMethods' => $m->compatible_delivery_methods ?? [],
            'displayOrder' => (int) $m->display_order,
            'isActive' => (bool) $m->is_active,
        ];
    }
}
