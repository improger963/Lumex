<?php

namespace App\Services\Pricing;

use App\Enums\PriceListType;
use App\Models\InventoryBalance;
use App\Models\PriceList;
use App\Models\PriceListItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\VolumePriceTier;
use App\Support\Qty;

/**
 * Deterministic price-list and volume-tier selection (Backend V5 §07 — §11).
 *
 * Selection order for a sellable's starting price: eligible lists sorted by
 * (priority asc, id asc) each consulted for an explicit item; the first hit
 * wins. Only then falls through to the stored base price (product
 * base_price_minor plus the signed variant delta). A sellable with neither an
 * explicit list price nor a positive base price resolves to null — "no price"
 * is never coerced to zero and never purchasable (§06).
 *
 * Restricted lists (wholesale/VIP/customer) are only ever considered when the
 * buyer holds a live assignment (§08) — guests cannot see them at all (§07).
 * Volume tiers keep the established whole-line ladder semantics: the highest
 * qualifying min_qty step applies to the entire line, exact decimal
 * comparisons via App\Support\Qty; graduated per-unit splitting is never
 * invented (§11).
 */
final class PriceListResolver
{
    /**
     * Lists the context may draw from, in deterministic selection order.
     *
     * @return list<PriceList>
     */
    public function eligibleLists(PricingContext $ctx): array
    {
        $at = $ctx->at;

        $query = PriceList::query()
            ->where('is_active', true)
            ->where(fn ($q) => $q->whereNull('valid_from')->orWhere('valid_from', '<=', $at))
            ->where(fn ($q) => $q->whereNull('valid_to')->orWhere('valid_to', '>', $at));

        if ($ctx->group === null && $ctx->assignedList === null) {
            $query->where('type', PriceListType::Retail->value);
        } else {
            $types = [PriceListType::Retail->value];
            if ($ctx->group !== null) {
                $types[] = $ctx->group->value;
            }
            $query->where(function ($q) use ($types, $ctx): void {
                $q->whereIn('type', $types)
                    ->orWhere($ctx->assignedList === null
                        ? fn ($inner) => $inner->whereRaw('0 = 1')
                        : fn ($inner) => $inner->where('id', $ctx->assignedList->id));
            });
        }

        return $query->orderBy('priority')->orderBy('id')->get()->all();
    }

    /**
     * Resolve starting unit prices for a set of sellables.
     *
     * @param  list<array{type: string, id: int}>  $pairs
     * @return array<string, array{minor: int, currency: string, list_id: int|null, list_code: string|null}|null>
     *                                                                                                            keyed "type:id"; null means "no valid price — not purchasable" (§06).
     */
    public function basePrices(array $pairs, PricingContext $ctx): array
    {
        $productIds = [];
        $variantIds = [];
        foreach ($pairs as $pair) {
            if ($pair['type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variantIds[] = $pair['id'];
            } else {
                $productIds[] = $pair['id'];
            }
        }

        /** @var array<int, Product> $products */
        $products = $productIds === [] ? [] : Product::query()->whereIn('id', $productIds)->get()->keyBy('id');

        /** @var array<int, ProductVariant> $variants */
        $variants = $variantIds === []
            ? []
            : ProductVariant::query()->with('product')->whereIn('id', $variantIds)->get()->keyBy('id');

        $out = [];

        $lists = $this->eligibleLists($ctx);
        $listIds = array_map(static fn (PriceList $l): int => (int) $l->id, $lists);
        $listOrder = array_flip($listIds);

        /** @var array<string, PriceListItem> $items */
        $items = [];
        if ($listIds !== []) {
            $itemQuery = PriceListItem::query()
                ->whereIn('price_list_id', $listIds)
                ->where(fn ($q) => $q->whereNull('valid_from')->orWhere('valid_from', '<=', $ctx->at))
                ->where(fn ($q) => $q->whereNull('valid_to')->orWhere('valid_to', '>', $ctx->at));

            $itemQuery->where(function ($q) use ($productIds, $variantIds): void {
                if ($productIds !== []) {
                    $q->orWhere(function ($inner) use ($productIds): void {
                        $inner->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)->whereIn('sellable_id', $productIds);
                    });
                }
                if ($variantIds !== []) {
                    $q->orWhere(function ($inner) use ($variantIds): void {
                        $inner->where('sellable_type', InventoryBalance::SELLABLE_VARIANT)->whereIn('sellable_id', $variantIds);
                    });
                }
            });

            // Deterministic pick: lowest (priority, id) list that has an item.
            $rows = $itemQuery->get()->sortBy(
                static fn (PriceListItem $i): int => ($listOrder[(int) $i->price_list_id] ?? PHP_INT_MAX) * 1_000_000_000 + (int) $i->id,
            );
            foreach ($rows as $row) {
                $key = $row->sellable_type.':'.$row->sellable_id;
                $items[$key] ??= $row;
            }
        }

        foreach ($pairs as $pair) {
            $key = $pair['type'].':'.$pair['id'];

            if (isset($items[$key])) {
                /** @var PriceListItem $item */
                $item = $items[$key];
                $list = $lists[$listOrder[(int) $item->price_list_id]];
                $out[$key] = [
                    'minor' => (int) $item->unit_price_minor,
                    'currency' => (string) $item->currency,
                    'list_id' => (int) $list->id,
                    'list_code' => $list->code,
                ];

                continue;
            }

            if ($pair['type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variant = $variants[$pair['id']] ?? null;
                $product = $variant?->product;
                $minor = $product === null
                    ? null
                    : (int) $product->base_price_minor + (int) $variant->price_delta_minor;
                $currency = $product?->currency ?? 'AMD';
            } else {
                $product = $products[$pair['id']] ?? null;
                $minor = $product === null ? null : (int) $product->base_price_minor;
                $currency = $product?->currency ?? 'AMD';
            }

            // §06: missing or non-positive stored price ⇒ never purchasable.
            $out[$key] = ($minor !== null && $minor > 0)
                ? ['minor' => $minor, 'currency' => $currency, 'list_id' => null, 'list_code' => null]
                : null;
        }

        return $out;
    }

    /**
     * Best whole-line volume tier for a quantity (§11), or null when none
     * qualifies. Highest min_qty wins — the established Run D ladder rule —
     * ties broken toward the most specific scope (variant > product >
     * list-wide), then id. Exact decimal comparisons via Qty; graduated
     * per-unit splitting is never invented.
     *
     * @return array{tier_id: int, percent: int|null, unit_price_minor: int|null, currency: string|null}|null
     */
    public function volumeTier(string $qty, PricingContext $ctx, int $productId, ?int $variantId, ?int $priceListId): ?array
    {
        $q = Qty::of($qty);

        $tiers = VolumePriceTier::query()
            ->active()
            ->where(function ($list) use ($priceListId): void {
                $list->whereNull('price_list_id');
                if ($priceListId !== null) {
                    $list->orWhere('price_list_id', $priceListId);
                }
            })
            ->where(function ($scope) use ($productId, $variantId): void {
                $scope->whereNull('sellable_type')
                    ->orWhere(function ($s) use ($productId): void {
                        $s->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)->where('sellable_id', $productId);
                    });
                if ($variantId !== null) {
                    $scope->orWhere(function ($s) use ($variantId): void {
                        $s->where('sellable_type', InventoryBalance::SELLABLE_VARIANT)->where('sellable_id', $variantId);
                    });
                }
            })
            ->where(fn ($w) => $w->whereNull('min_qty')->orWhere('min_qty', '<=', $q))
            ->where(fn ($w) => $w->whereNull('max_qty')->orWhere('max_qty', '>=', $q))
            ->get()
            ->filter(
                fn (VolumePriceTier $t): bool => $t->customer_group === null
                    || $t->customer_group === $ctx->group?->value,
            );

        $best = $tiers->sortBy(fn (VolumePriceTier $t): array => [
            -((float) $t->min_qty), // decimal(14,3) at scale 3 orders exactly in float64
            $t->sellable_type === InventoryBalance::SELLABLE_VARIANT ? 0 : ($t->sellable_type === InventoryBalance::SELLABLE_PRODUCT ? 1 : 2),
            (int) $t->id,
        ])->first();

        return $best === null ? null : [
            'tier_id' => (int) $best->id,
            'percent' => $best->percent === null ? null : (int) $best->percent,
            'unit_price_minor' => $best->unit_price_minor === null ? null : (int) $best->unit_price_minor,
            'currency' => $best->currency,
        ];
    }
}
