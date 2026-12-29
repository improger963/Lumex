<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create / update a product variant (V3 §11).
 *
 * Establishes a consistent sellable-item identity (variant SKU) while leaving
 * stock to V4. The combination axes are normalised into a deterministic
 * combo_key so duplicate colour/finish/size permutations on the same product are
 * refused (mirroring the product_variants unique index) rather than silently
 * coalesced.
 */
final class UpsertVariant
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, Product $product, ?ProductVariant $variant, array $input): ProductVariant
    {
        $isCreate = $variant === null;
        $sku = trim((string) ($input['sku'] ?? $variant?->sku ?? ''));

        $result = DB::transaction(function () use ($actor, $product, $variant, $input, $isCreate, $sku): ProductVariant {
            if ($sku === '') {
                throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.SKU_TAKEN'));
            }
            if (ProductVariant::query()->where('sku', $sku)->when($variant, fn ($q) => $q->where('id', '!=', $variant->id))->exists()) {
                throw new ApiException(409, 'SKU_TAKEN', __('catalog.errors.SKU_TAKEN'));
            }

            $combination = $this->combination($input);
            // A partial update that omits every combination axis must preserve
            // the recorded combination instead of resetting it to the bare
            // 'default' key, which would silently disable duplicate refusal.
            if ($combination === [] && $variant !== null
                && ! array_key_exists('combination', $input)
                && ! array_key_exists('color', $input)
                && ! array_key_exists('finish', $input)
                && ! array_key_exists('size', $input)) {
                $combination = (array) ($variant->combination ?? []);
            }
            $comboKey = $this->comboKey($combination);

            $clash = ProductVariant::query()
                ->where('product_id', $product->id)
                ->where('combo_key', $comboKey)
                ->when($variant, fn ($q) => $q->where('id', '!=', $variant->id))
                ->exists();
            if ($clash) {
                throw new ApiException(409, 'DUPLICATE_VARIANT', __('catalog.errors.DUPLICATE_VARIANT'));
            }

            $attrs = [
                'product_id' => $product->id,
                'sku' => $sku,
                'combo_key' => $comboKey,
                'combination' => $combination,
                'finish' => $input['finish'] ?? $combination['finish'] ?? $variant?->finish,
                'size' => $input['size'] ?? $combination['size'] ?? $variant?->size,
                'is_active' => (bool) ($input['isActive'] ?? $variant?->is_active ?? true),
                'sort_order' => (int) ($input['order'] ?? $variant?->sort_order ?? 0),
            ];
            // A partial update that omits the price delta preserves the recorded
            // one; a create without a delta starts at zero.
            $deltaMinor = $this->toMinor($input['priceDelta'] ?? null);
            if ($isCreate) {
                $attrs['price_delta_minor'] = $deltaMinor ?? 0;
            } elseif ($deltaMinor !== null) {
                $attrs['price_delta_minor'] = $deltaMinor;
            }
            if (array_key_exists('colorHex', $input)) {
                $attrs['color_hex'] = $input['colorHex'] !== null && $input['colorHex'] !== ''
                    ? ltrim((string) $input['colorHex'], '#')
                    : null;
            }
            if (array_key_exists('dimensions', $input)) {
                $attrs['dimensions'] = $input['dimensions'];
            }
            // Per-variant purchase cost (acquisition data, admin-only): an
            // explicit null clears the recorded cost, an absent key preserves it.
            if (array_key_exists('cost', $input)) {
                $attrs['cost_minor'] = $this->toMinor($input['cost']);
            }

            if ($isCreate) {
                $variant = ProductVariant::query()->create($attrs);
            } else {
                $variant->forceFill($attrs)->save();
            }

            $this->emit(
                $this->request,
                AuditEvent::ProductUpdated,
                'variant.changed',
                'variant',
                (string) $variant->id,
                [(string) $product->id, (string) $variant->id],
                $actor,
                hint: ['productId' => (string) $product->id, 'sku' => $variant->sku],
                auditMeta: ['sku' => $variant->sku, 'combo' => $comboKey],
                adminOnly: ! $product->isPublished(),
            );

            return $variant->refresh();
        });

        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('availability');
        $this->cache->forgetEntity('product', (string) $product->id);

        return $result;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, string>
     */
    private function combination(array $input): array
    {
        $raw = (array) ($input['combination'] ?? []);
        // Top-level finish / size are first-class combination axes (§11).
        foreach (['color', 'finish', 'size'] as $axis) {
            if (! empty($input[$axis])) {
                $raw[$axis] = (string) $input[$axis];
            }
        }

        return array_filter(
            array_map(static fn ($v) => is_scalar($v) ? trim((string) $v) : null, $raw),
            static fn ($v) => $v !== null && $v !== '',
        );
    }

    /**
     * @param  array<string, string>  $combination
     */
    private function comboKey(array $combination): string
    {
        ksort($combination);
        $parts = [];
        foreach ($combination as $axis => $value) {
            $parts[] = mb_strtolower($axis).'='.mb_strtolower($value);
        }

        return implode('|', $parts) ?: 'default';
    }
}
