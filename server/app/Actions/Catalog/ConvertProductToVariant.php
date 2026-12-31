<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Actions\Inventory\AdjustStock;
use App\Enums\AdjustmentReason;
use App\Enums\AuditEvent;
use App\Enums\OrderStatus;
use App\Enums\ProductStatus;
use App\Enums\ReservationStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\CatalogCache;
use App\Support\VariantParentRules;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Convert an existing standalone product into a variant of another product.
 *
 * The operation is a RE-PARENTING of one sellable identity, never a copy: the
 * source row survives (it is what history, invoices and audit already point at),
 * its commercial identity (SKU, name, price, cost, images, typed attributes)
 * moves onto a real variant built by {@link UpsertVariant}, and the physical
 * stock is moved exclusively through {@link AdjustStock} — the existing business
 * action — so every unit is explained by an immutable ledger pair instead of a
 * direct balance write.
 *
 * Never touched: order_items, purchase_order_items, price_history,
 * inventory_movements/adjustments/count rows and the source primary key, slug and
 * LX code. That is what keeps historical documents and customer-facing URLs
 * meaningful after the conversion (VariantParentRules::convertedVariant()).
 *
 * Re-pointed because it is live work-in-progress rather than history: cart lines,
 * wishlist lines and active price targets, so a customer's basket keeps the exact
 * sellable it was holding.
 *
 * Anything that cannot be preserved refuses BEFORE the first write: active
 * reservations, unfinished orders, a source that still owns its own variant
 * family, an already converted source, a category change without explicit
 * confirmation, and every parent rejected by {@link VariantParentRules}.
 */
final class ConvertProductToVariant
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
        private readonly UpsertVariant $variants,
        private readonly AdjustStock $adjustStock,
        private readonly SetProductStatus $setStatus,
    ) {}

    /**
     * Non-destructive preview: what will move, what stays, every refusal reason.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function preview(User $actor, Product $source, array $input): array
    {
        $parent = $this->resolveParent($input);
        $report = $this->dependencies($source);
        $blockers = $this->blockers($source, $parent, $report);

        return [
            'source' => $this->side($actor, $source),
            'parent' => $parent !== null ? $this->side($actor, $parent) : null,
            'planned' => $this->planned($source, $parent),
            'dependencies' => $report,
            'blockers' => $blockers,
            'canConvert' => $blockers === [],
        ];
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{variant: ProductVariant, parent: Product, source: Product}
     */
    public function handle(User $actor, Product $source, array $input): array
    {
        $parent = $this->resolveParent($input);
        if ($parent === null) {
            throw new ApiException(422, 'CONVERSION_PARENT_NOT_FOUND', __('catalog.errors.CONVERSION_PARENT_NOT_FOUND'));
        }

        $report = $this->dependencies($source);
        foreach ($this->blockers($source, $parent, $report, $input) as $blocker) {
            throw new ApiException(409, $blocker['code'], $blocker['message']);
        }

        $canCost = $actor->canPermission('products.costPrice');
        $barcode = $source->barcode;
        $sku = (string) $source->sku;

        $variant = DB::transaction(function () use ($actor, $source, $parent, $canCost, $barcode, $sku): ProductVariant {
            // 1. The variant itself, through the one existing variant action. The
            //    trailing argument declares that SKU/barcode are TRANSFERRED from the
            //    source row, so reserving them here is not a duplicate identity.
            $variant = $this->variants->handle($actor, $parent, null, [
                'sku' => $sku,
                'barcode' => $barcode,
                'combination' => $this->axes($source),
                'label' => $source->localized('name'),
                'priceDelta' => $this->major((int) $source->base_price_minor - (int) $parent->base_price_minor),
                'cost' => $canCost && $source->cost_price_minor !== null ? $this->major((int) $source->cost_price_minor) : null,
                'isActive' => $source->status === ProductStatus::Published,
                'order' => (int) DB::table('product_variants')->where('product_id', $parent->id)->max('sort_order'),
            ], $source);

            // 2. Provenance: which product row this variant used to be. This is what
            //    keeps the old URL, the audit trail and the LX mapping resolvable.
            $variant->forceFill(['origin_product_id' => $source->id])->save();

            // 3. Stock: one out/in adjustment pair per balance row, idempotency-keyed
            //    by the source row so a replay never posts twice (§9).
            $this->moveStock($actor, $source, $variant, $canCost);

            // 4. Media and typed attributes follow the sellable they describe.
            DB::table('product_images')->where('product_id', $source->id)->whereNull('variant_id')
                ->update(['product_id' => $parent->id, 'variant_id' => $variant->id]);
            DB::table('product_attribute_values')->where('product_id', $source->id)->whereNull('variant_id')
                ->update(['product_id' => $parent->id, 'variant_id' => $variant->id]);

            // 5. Live references re-pointed to the exact new sellable.
            $this->repoint($source, $parent, $variant);

            // 6. A barcode may only ever mean one sellable, so it leaves the retired
            //    row once the variant holds it.
            if ($barcode !== null && $barcode !== '') {
                DB::table('products')->where('id', $source->id)->update(['barcode' => null]);
            }

            return $variant;
        });

        // 7. Retire the source product through the lifecycle action: the row, its
        //    slug, its LX code and its history all survive; only the state changes.
        $this->setStatus->handle($actor, $source->fresh(), ProductStatus::Archived);

        $this->emit(
            $this->request,
            AuditEvent::ProductUpdated,
            'product.converted_to_variant',
            'product',
            (string) $parent->id,
            [(string) $source->id, (string) $parent->id, (string) $variant->id],
            $actor,
            hint: ['sku' => $variant->sku, 'fromProductId' => (string) $source->id, 'variantId' => (string) $variant->id],
            changedFields: ['variant', 'stock', 'status'],
            auditMeta: ['parentId' => (string) $parent->id, 'transferredSku' => $sku],
            adminOnly: ! $parent->isPublished(),
        );

        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('availability');
        $this->cache->forgetEntity('product', (string) $source->id);
        $this->cache->forgetEntity('product', (string) $parent->id);

        return [
            'variant' => $variant->fresh(['product']),
            'parent' => $parent->fresh(),
            'source' => $source->fresh(),
        ];
    }

    /**
     * Resolve the requested parent. Both the numeric id and the LX internal code
     * are accepted because the picker displays codes (§8) — resolving what the
     * operator saw keeps the dialog and the write on one source of truth.
     *
     * @param  array<string, mixed>  $input
     */
    public function resolveParent(array $input): ?Product
    {
        $reference = trim((string) ($input['parentProductId'] ?? ''));
        if ($reference === '') {
            return null;
        }

        if (ctype_digit($reference)) {
            return Product::query()->find((int) $reference);
        }

        $productId = Product::idFromInternalCode($reference);
        if ($productId !== null) {
            return Product::query()->find($productId);
        }

        $variantId = ProductVariant::idFromInternalCode($reference);
        if ($variantId !== null) {
            return ProductVariant::query()->with('product')->find($variantId)?->product;
        }

        return Product::query()->where('sku', $reference)->first();
    }

    /** @return array<string, mixed> */
    private function dependencies(Product $source): array
    {
        $id = (int) $source->id;
        $balances = DB::table('inventory_balances')
            ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)
            ->where('sellable_id', $id)
            ->get();

        $onHand = 0.0;
        $reserved = 0.0;
        foreach ($balances as $balance) {
            $onHand += (float) $balance->on_hand_qty;
            $reserved += (float) $balance->reserved_qty;
        }

        return [
            'stock' => ['onHand' => $onHand, 'reserved' => $reserved, 'available' => $onHand - $reserved],
            'activeReservations' => DB::table('inventory_reservations')
                ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)
                ->where('sellable_id', $id)
                ->where('status', ReservationStatus::Active->value)
                ->count(),
            'openOrders' => DB::table('order_items')
                ->join('orders', 'orders.id', '=', 'order_items.order_id')
                ->where('order_items.product_id', $id)
                ->whereNotIn('orders.status', [OrderStatus::Completed->value, OrderStatus::Cancelled->value])
                ->count(),
            'ownVariants' => DB::table('product_variants')->where('product_id', $id)->count(),
            'alreadyConverted' => VariantParentRules::convertedVariant($source) !== null,
            'images' => DB::table('product_images')->where('product_id', $id)->count(),
            'attributes' => DB::table('product_attribute_values')->where('product_id', $id)->whereNull('variant_id')->count(),
            'repointed' => [
                'cartItems' => DB::table('cart_items')
                    ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)->where('sellable_id', $id)->count(),
                'wishlistItems' => DB::table('wishlist_items')->where('product_id', $id)->whereNull('variant_id')->count(),
                'priceTargets' => DB::table('price_list_items')
                    ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)->where('sellable_id', $id)->count()
                    + DB::table('volume_price_tiers')
                        ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)->where('sellable_id', $id)->count(),
            ],
            'preserved' => [
                'orderItems' => DB::table('order_items')->where('product_id', $id)->count(),
                'purchaseOrderItems' => DB::table('purchase_order_items')->where('product_id', $id)->count(),
                'movements' => DB::table('inventory_movements')->where('product_id', $id)->count(),
                'adjustments' => DB::table('inventory_adjustments')->where('product_id', $id)->count(),
                'priceHistory' => DB::table('price_history')->where('product_id', $id)->count(),
                'reviews' => DB::table('product_reviews')->where('product_id', $id)->count(),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $report
     * @param  array<string, mixed>  $input
     * @return list<array{code: string, message: string}>
     */
    private function blockers(?Product $source, ?Product $parent, array $report, array $input = []): array
    {
        $codes = VariantParentRules::blockers($parent, $source);

        if ($report['alreadyConverted']) {
            $codes[] = 'CONVERSION_ALREADY_CONVERTED';
        }
        if ((int) $report['ownVariants'] > 0) {
            $codes[] = 'CONVERSION_SOURCE_HAS_VARIANTS';
        }
        if ((int) $report['activeReservations'] > 0) {
            $codes[] = 'CONVERSION_BLOCKED_RESERVATIONS';
        }
        if ((int) $report['openOrders'] > 0) {
            $codes[] = 'CONVERSION_BLOCKED_OPEN_ORDERS';
        }
        if ((float) $report['stock']['reserved'] > 0) {
            $codes[] = 'CONVERSION_SOURCE_IS_STOCKED_ONLY';
        }
        if ($parent !== null
            && (int) $source?->category_id !== (int) $parent->category_id
            && ! filter_var($input['confirmCategoryChange'] ?? false, FILTER_VALIDATE_BOOLEAN)) {
            $codes[] = 'CONVERSION_BLOCKED_PARENT_CATEGORY';
        }

        return array_values(array_map(
            static fn (string $code): array => ['code' => $code, 'message' => (string) __('catalog.errors.'.$code)],
            array_values(array_unique($codes)),
        ));
    }

    /**
     * The variant's own distinguishing axes, read from the source product's typed
     * colour/size/finish values. Nothing is invented: when the product carries no
     * variant-axis attribute the variant keeps the base combination key.
     *
     * @return array<string, string>
     */
    private function axes(Product $source): array
    {
        if (! $source->relationLoaded('attributeValues')) {
            $source->load('attributeValues.attribute.translations', 'attributeValues.option.translations');
        }

        $axes = [];
        foreach ($source->attributeValues as $value) {
            if ($value->variant_id !== null || ! $value->relationLoaded('attribute')) {
                continue;
            }
            $code = strtolower((string) $value->attribute->code);
            if (! in_array($code, ['color', 'colour', 'finish', 'size'], true)) {
                continue;
            }
            $text = $code === 'size'
                ? trim((string) ($value->value_text ?? $value->value_number ?? ''))
                : $this->axisText($value);
            if ($text !== '') {
                $axes[$code] = $text;
            }
        }

        return $axes;
    }

    /**
     * The readable value of a colour/finish axis: the translated option label of a
     * Select value when the relation was loaded with it, the stored text otherwise.
     */
    private function axisText(mixed $value): string
    {
        if ($value->relationLoaded('option') && $value->option !== null) {
            $label = (string) ($value->option->localized('label')['hy'] ?? '');
            if ($label !== '') {
                return $label;
            }
        }

        return trim((string) ($value->value_text ?? ''));
    }

    /**
     * @return array<string, mixed>
     */
    private function planned(Product $source, ?Product $parent): array
    {
        return [
            'sku' => $source->sku,
            'barcode' => $source->barcode,
            'label' => $source->localized('name'),
            // A variant code derives from the new primary key, so only the outgoing
            // code is knowable before the insert.
            'internalCode' => null,
            'previousInternalCode' => $source->internalCode(),
            'priceMinor' => (int) $source->base_price_minor,
            'priceDeltaMinor' => $parent !== null ? (int) $source->base_price_minor - (int) $parent->base_price_minor : null,
            'categoryId' => $parent?->category_id !== null ? (string) $parent->category_id : null,
            'categoryChanges' => $parent !== null && (int) $source->category_id !== (int) $parent->category_id,
            'isActive' => $source->status === ProductStatus::Published,
        ];
    }

    /** @return array<string, mixed> */
    private function side(User $actor, Product $product): array
    {
        $payload = [
            'id' => (string) $product->id,
            'sku' => $product->sku,
            'internalCode' => $product->internalCode(),
            'barcode' => $product->barcode,
            'name' => $product->localized('name'),
            'slug' => $product->slug,
            'status' => $product->status->value,
            'priceMinor' => (int) $product->base_price_minor,
            'variantCount' => DB::table('product_variants')->where('product_id', $product->id)->count(),
            'categoryId' => $product->category_id !== null ? (string) $product->category_id : null,
            // The preview has to show what the operator is about to merge: the brand
            // and the leading media of each side, read directly so no eager load is
            // assumed on a route-bound model.
            'brandName' => $product->brand_id !== null
                ? DB::table('brands')->where('id', $product->brand_id)->value('name')
                : null,
            'images' => DB::table('product_images')
                ->where('product_id', $product->id)
                ->whereNull('variant_id')
                ->where('disk', 'public')
                ->orderBy('sort_order')
                ->limit(4)
                ->pluck('path')
                ->map(fn (string $path): string => (string) url('/storage/'.$path))
                ->all(),
        ];
        // Confidential acquisition cost follows the same gate as every projection:
        // the server decides, the payload cannot opt in (§15).
        if ($actor->canPermission('products.costPrice')) {
            $payload['costMinor'] = $product->cost_price_minor;
        }

        return $payload;
    }

    /**
     * Move every unit out of the product sellable and into the variant sellable
     * through AdjustStock, so the ledger (and the adjustment records behind it)
     * stay the only account of the transfer.
     */
    private function moveStock(User $actor, Product $source, ProductVariant $variant, bool $canCost): void
    {
        $rows = DB::table('inventory_balances')
            ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)
            ->where('sellable_id', $source->id)
            ->where('on_hand_qty', '!=', 0)
            ->get();

        foreach ($rows as $row) {
            $qty = (float) $row->on_hand_qty;
            if ($qty === 0.0) {
                continue;
            }

            $note = sprintf('convert product:%d -> variant:%d', $source->id, $variant->id);

            // Leaving the product sellable: a negative delta, so AdjustStock posts
            // adjustment_out and the engine refuses anything that would go below the
            // reserved quantity instead of silently inventing stock.
            $this->adjustStock->handle($actor, InventoryBalance::SELLABLE_PRODUCT, (int) $source->id, [
                'reason' => AdjustmentReason::Correction->value,
                'quantity' => (string) -$qty,
                'note' => $note,
                'idempotencyKey' => "convert:{$source->id}:out:{$row->id}",
            ]);

            // Entering the variant sellable: the same units, never a second copy.
            $this->adjustStock->handle($actor, InventoryBalance::SELLABLE_VARIANT, (int) $variant->id, [
                'reason' => AdjustmentReason::Correction->value,
                'quantity' => (string) $qty,
                'note' => $note,
                'unitCost' => $canCost ? $source->cost_price_minor : null,
                'currency' => $source->currency,
                'idempotencyKey' => "convert:{$source->id}:in:{$row->id}",
            ]);
        }
    }

    /** Live, non-historical references that must keep the exact sellable identity. */
    private function repoint(Product $source, Product $parent, ProductVariant $variant): void
    {
        DB::table('cart_items')
            ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)
            ->where('sellable_id', $source->id)
            ->update([
                'product_id' => $parent->id,
                'variant_id' => $variant->id,
                'sellable_type' => InventoryBalance::SELLABLE_VARIANT,
                'sellable_id' => $variant->id,
            ]);

        DB::table('wishlist_items')
            ->where('product_id', $source->id)
            ->whereNull('variant_id')
            ->update(['product_id' => $parent->id, 'variant_id' => $variant->id]);

        foreach (['price_list_items', 'volume_price_tiers'] as $table) {
            DB::table($table)
                ->where('sellable_type', InventoryBalance::SELLABLE_PRODUCT)
                ->where('sellable_id', $source->id)
                ->update(['sellable_type' => InventoryBalance::SELLABLE_VARIANT, 'sellable_id' => $variant->id]);
            DB::table($table)->where('product_id', $source->id)
                ->update(['product_id' => $parent->id, 'variant_id' => $variant->id]);
        }
    }

    private function major(int $minor): string
    {
        return number_format($minor / 100, 2, '.', '');
    }
}
