<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\OrderItem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Frozen order line snapshot (Backend V6 §18/§19). Renders what was ACTUALLY
 * charged at placement — later catalog, pricing or promotion changes never
 * rewrite these rows. `cost_minor` is the COGS snapshot and is strictly
 * confidential: it renders only in the admin view for a products.costPrice
 * holder, and never in the customer projection (§29/§36).
 *
 * @mixin OrderItem
 */
final class OrderItemResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    public function __construct(OrderItem $item, private readonly bool $admin = false, private readonly bool $costed = false)
    {
        parent::__construct($item);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var OrderItem $i */
        $i = $this->resource;

        $locale = app()->getLocale();

        $out = [
            'id' => (string) $i->id,
            'sellableType' => $i->sellable_type,
            'sellableId' => (string) $i->sellable_id,
            'productId' => $i->product_id !== null ? (string) $i->product_id : null,
            'variantId' => $i->variant_id !== null ? (string) $i->variant_id : null,
            'sku' => $i->sku,
            'variantLabel' => $this->variantLabel($i),
            'manufacturerModel' => $i->manufacturer_model,
            'name' => $i->{in_array($locale, ['hy', 'ru'], true) ? "name_{$locale}" : 'name_hy'},
            'image' => $i->image_path,
            'unit' => $i->unit,
            'quantity' => $this->qty($i->quantity),
            'fulfilledQty' => $this->qty($i->fulfilled_qty),
            'unitPrice' => $this->major((int) $i->unit_applied_minor),
            'unitBase' => $this->major((int) $i->unit_base_minor),
            'lineDiscount' => $this->major((int) $i->line_discount_minor),
            'cartAllocation' => $this->major((int) $i->cart_allocation_minor),
            'lineTotal' => $this->major((int) $i->line_total_minor),
            'currency' => $i->currency,
        ];

        if ($this->admin) {
            $out['attributesSnapshot'] = $i->attributes_snapshot;
            $out['variantConfigSnapshot'] = $i->variant_config_snapshot;
            $out['commercialRefs'] = $i->commercial_refs;
            // COGS is a separate confidential gate even inside the admin view (§24/§36).
            $out['unitCost'] = $this->costed ? $this->major($i->cost_minor) : null;
        }

        return $out;
    }

    /** @return array{hy: string, ru: string}|null */
    private function variantLabel(OrderItem $item): ?array
    {
        $values = array_values(array_filter(
            (array) ($item->variant_config_snapshot ?? []),
            fn ($value): bool => is_scalar($value) && trim((string) $value) !== '',
        ));
        if ($values === []) {
            return null;
        }
        $label = implode(' / ', array_map('strval', $values));

        return ['hy' => $label, 'ru' => $label];
    }
}
