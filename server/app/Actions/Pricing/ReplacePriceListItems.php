<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceList;
use App\Models\PriceListItem;
use App\Models\PricingRevision;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Replace a price list's per-sellable prices (Backend V5 §07).
 *
 * Whole-set replacement, not a merge: the submitted list becomes exactly the
 * rows the list has, so removals can never hide in a stale partial edit.
 * Every price arrives in major AMD units and goes through MoneyParser — the
 * engine records exactly what an authorized operator set and invents nothing
 * (§05/§06): a missing row falls through to the next list or the base price.
 * Sellable references (product or correctly-owned variant) are verified here
 * so dangling rows never enter pricing.
 */
final class ReplacePriceListItems
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  list<array{type: string, id: int|string, price: string|int|float|null, valid_from?: mixed, valid_to?: mixed, note?: string|null}>  $items
     * @return array{replaced: int, removed: int}
     */
    public function handle(User $actor, PriceList $list, array $items, mixed $expectedVersion = null): array
    {
        $this->guardVersion((int) $list->version, $expectedVersion);

        $seen = [];
        $rows = [];

        foreach ($items as $item) {
            $type = (string) $item['type'];

            if (! in_array($type, [InventoryBalance::SELLABLE_PRODUCT, InventoryBalance::SELLABLE_VARIANT], true)) {
                throw new ApiException(422, 'SELLABLE_INVALID', __('pricing.errors.SELLABLE_INVALID'));
            }

            $id = (int) $item['id'];
            $pairKey = $type.':'.$id;

            if (isset($seen[$pairKey])) {
                throw new ApiException(422, 'DUPLICATE_SELLABLE', __('pricing.errors.DUPLICATE_SELLABLE'));
            }
            $seen[$pairKey] = true;

            [$productId, $variantId] = $this->resolveSellable($type, $id);

            $minor = $this->toMinor($item['price'] ?? null);

            if ($minor === null || $minor <= 0) {
                // A list row without a real price would mean "invented zero" (§06).
                throw new ApiException(422, 'PRICE_INVALID', __('pricing.errors.PRICE_INVALID'));
            }

            $rows[] = [
                'sellable_type' => $type,
                'sellable_id' => $id,
                'product_id' => $productId,
                'variant_id' => $variantId,
                'unit_price_minor' => $minor,
                'currency' => config('lumex.pricing.currency', 'AMD'),
                'valid_from' => $item['valid_from'] ?? null,
                'valid_to' => $item['valid_to'] ?? null,
                'note' => $item['note'] ?? null,
                'created_by' => $actor->id,
                'updated_by' => $actor->id,
            ];
        }

        $removed = 0;

        DB::transaction(function () use ($list, $rows, &$removed): void {
            $keep = [];

            foreach ($rows as $row) {
                $existing = PriceListItem::query()
                    ->where('price_list_id', $list->id)
                    ->where('sellable_type', $row['sellable_type'])
                    ->where('sellable_id', $row['sellable_id'])
                    ->first();

                if ($existing !== null) {
                    $existing->fill($row)->save();
                    $keep[] = $existing->id;
                } else {
                    $keep[] = $list->items()->create($row)->id;
                }
            }

            $removed = $keep === []
                ? $list->items()->delete()
                : $list->items()->whereKeyNot($keep)->delete();

            $this->bumpVersion($list);

            // Stored inputs changed: every cached quote on the old revision
            // must report stale (§24).
            PricingRevision::bump('global');
        });

        $list->refresh();

        $this->emit(
            $this->request,
            AuditEvent::PriceListUpdated,
            'price_list.updated',
            'price_list',
            (string) $list->id,
            array_values(array_unique(array_map(fn (array $r): string => (string) $r['product_id'], $rows))),
            $actor,
            changedFields: ['items'],
            auditMeta: ['replaced' => count($rows), 'removed' => $removed],
            version: (int) $list->version,
        );

        return ['replaced' => count($rows), 'removed' => $removed];
    }

    /** @return array{0: int, 1: int|null} product_id + optional variant_id */
    private function resolveSellable(string $type, int $id): array
    {
        if ($type === InventoryBalance::SELLABLE_PRODUCT) {
            $product = Product::query()->whereKey($id)->first();

            if ($product === null) {
                throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('pricing.errors.SELLABLE_NOT_FOUND'));
            }

            return [(int) $product->id, null];
        }

        $variant = ProductVariant::query()->with('product')->whereKey($id)->first();

        if ($variant === null || $variant->product === null) {
            throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('pricing.errors.SELLABLE_NOT_FOUND'));
        }

        return [(int) $variant->product->id, (int) $variant->id];
    }
}
