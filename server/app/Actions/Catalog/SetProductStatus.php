<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Enums\ProductStatus;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\CategoryAttribute;
use App\Models\Product;
use App\Models\User;
use App\Support\AttributeValueResolver;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Product lifecycle transitions (V3 §07): draft ⇄ published ⇄ archived.
 *
 * Publication status is kept strictly separate from inventory availability
 * (§23) — this only flips the catalog state machine and stamps the relevant
 * timestamp. Publishing runs the same completeness gate as an edit, but against
 * already-persisted attribute values, so an admin can publish a fully-drafted
 * product without resending its specs. Archive is reversible (soft state); no row
 * is ever destroyed here.
 */
final class SetProductStatus
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    public function handle(User $actor, Product $product, ProductStatus $to, ?int $expectedVersion = null): Product
    {
        $from = $product->status;

        $result = DB::transaction(function () use ($actor, $product, $to, $from, $expectedVersion): Product {
            $this->guardVersion((int) $product->version, $expectedVersion);

            if ($to === ProductStatus::Published) {
                $this->assertPublishable($product);
            }

            $attrs = ['status' => $to];
            if ($to === ProductStatus::Published && $product->published_at === null) {
                $attrs['published_at'] = Carbon::now();
            }
            if ($to === ProductStatus::Archived) {
                $attrs['archived_at'] = Carbon::now();
            }
            if ($to === ProductStatus::Draft) {
                $attrs['archived_at'] = null;
            }

            $product->forceFill($attrs)->save();
            $this->bumpVersion($product);

            $this->emit(
                $this->request,
                match ($to) {
                    ProductStatus::Published => AuditEvent::ProductPublished,
                    ProductStatus::Archived => AuditEvent::ProductArchived,
                    default => AuditEvent::ProductUpdated,
                },
                'product.changed',
                'product',
                (string) $product->id,
                [(string) $product->id],
                $actor,
                hint: ['slug' => $product->slug, 'status' => $to->value],
                changedFields: ['status'],
                auditMeta: ['from' => $from->value, 'to' => $to->value],
                version: (int) $product->version,
                // Only a published product is a public storefront change.
                adminOnly: $to !== ProductStatus::Published,
            );

            return $product->refresh();
        });

        $this->cache->forgetFamily('product');
        $this->cache->forgetFamily('search');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetEntity('product', (string) $product->id);

        return $result;
    }

    private function assertPublishable(Product $product): void
    {
        if ($product->translationValue('name') === null || $product->translationValue('name') === '') {
            throw new ApiException(422, 'INCOMPLETE_PRODUCT', __('catalog.errors.INCOMPLETE_PRODUCT'));
        }
        if ($product->category_id === null || $product->base_price_minor === null) {
            throw new ApiException(422, 'INCOMPLETE_PRODUCT', __('catalog.errors.INCOMPLETE_PRODUCT'));
        }

        $required = CategoryAttribute::query()
            ->where('category_id', $product->category_id)
            ->where('is_required', true)
            ->pluck('attribute_definition_id')
            ->all();

        if ($required === []) {
            return;
        }

        $codes = AttributeDefinition::query()->whereIn('id', $required)->pluck('code')->all();
        $filledCodes = $product->attributeValues()
            ->whereNull('variant_id')
            ->with('attribute:id,code')
            ->whereHas('attribute', fn ($q) => $q->whereIn('code', $codes))
            ->get()
            ->filter(fn ($av) => AttributeValueResolver::isFilled(
                $av->value_text ?? $av->value_number ?? $av->value_bool ?? $av->value_option_id ?? $av->value_multi,
            ))
            ->map(fn ($av) => $av->attribute?->code)
            ->filter()
            ->all();

        foreach ($codes as $code) {
            if (! in_array($code, $filledCodes, true)) {
                throw new ApiException(422, 'MISSING_REQUIRED_ATTRIBUTE', __('catalog.errors.MISSING_REQUIRED_ATTRIBUTE', ['code' => $code]), ['attributeCode' => $code]);
            }
        }
    }
}
