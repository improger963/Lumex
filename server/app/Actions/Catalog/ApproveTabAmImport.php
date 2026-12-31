<?php

namespace App\Actions\Catalog;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Exceptions\ApiException;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\TabamSeen;
use App\Models\User;
use App\Services\Catalog\ProductImporter;
use App\Services\Import\TabAmFetchGuard;
use App\Support\CatalogCache;
use App\Support\MoneyParser;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

/**
 * Create-only approval of selected TAB.am preview rows (source ingestion).
 *
 * This is the ONLY place a TAB.am preview becomes catalog data, and it is strictly
 * additive: it never updates an existing product/variant's price, stock, images or
 * publication state (§14). Everything the preview showed is REVALIDATED at apply
 * time — cross-type duplicates (product/variant/archived), category and brand
 * mappings (never written null), and server-money price/cost figures — so an edit
 * made between preview and approval cannot slip through.
 *
 * Parents are created before their variants using the existing writers
 * ({@see ProductImporter} for the product, {@see UpsertVariant} for the child,
 * {@see AddProductImage} for media); no parallel product writer is introduced. A
 * variant whose parent is an already-published product is STAGED rather than
 * attached when attaching could expose it or move the parent's price — the row
 * stays pending for a later, explicit decision (§11). Rows the operator did not
 * approve are left untouched so a partially-approved batch keeps its review tail.
 */
final class ApproveTabAmImport
{
    public function __construct(
        private readonly ProductImporter $importer,
        private readonly UpsertVariant $variants,
        private readonly AddProductImage $images,
        private readonly TabAmFetchGuard $guard,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  list<array<string, mixed>>  $decisions
     * @return list<array<string, mixed>>  per-row outcomes
     */
    public function handle(User $actor, ProductImport $import, array $decisions): array
    {
        if ($import->source_kind !== 'tabam') {
            throw new ApiException(422, 'BAD_REQUEST', __('catalog.errors.UNSUPPORTED_FORMAT'));
        }

        $canCost = $actor->canPermission('products.costPrice');
        $rowsById = $import->rows()->get()->keyBy('id');

        // Two passes: standalone/parent rows first, then child variant rows.
        $parents = [];
        $children = [];
        foreach ($decisions as $d) {
            if (($d['parent_import_row_id'] ?? null) || ! empty($d['parent_product_id'])) {
                $children[] = $d;
            } else {
                $parents[] = $d;
            }
        }

        $createdProducts = [];   // parent import-row id => product id
        $outcomes = [];

        foreach ($parents as $d) {
            $outcomes[] = $this->applyProduct($actor, $import, $rowsById, $d, $canCost, $createdProducts);
        }
        foreach ($children as $d) {
            $outcomes[] = $this->applyVariant($actor, $import, $rowsById, $d, $canCost, $createdProducts);
        }

        $import->forceFill([
            'created_rows' => $import->created_rows + count(array_filter($outcomes, fn ($o) => $o['status'] === 'created' || $o['status'] === 'variant_created')),
            'failed_rows' => $import->failed_rows + count(array_filter($outcomes, fn ($o) => $o['status'] === 'error')),
        ])->save();

        if ($outcomes !== []) {
            $this->cache->flush();
            event(new CatalogEvent(
                audit: AuditEvent::ProductImported,
                broadcastType: 'import.approved',
                entityIds: array_values(array_map(fn ($o) => (string) ($o['product_id'] ?? $o['row_id'] ?? ''), $outcomes)),
                actor: $actor,
                targetType: 'product_import',
                targetId: (string) $import->id,
                auditMeta: ['source' => 'tabam', 'rows' => count($outcomes)],
                adminOnly: true,
                requestId: (string) request()->attributes->get('lumex_request_id'),
            ));
        }

        return $outcomes;
    }

    /**
     * @param  \Illuminate\Support\Collection<int, ProductImportRow>  $rowsById
     * @param  array<string, mixed>  $d
     * @param  array<int, int>  $createdProducts
     * @return array<string, mixed>
     */
    private function applyProduct(User $actor, ProductImport $import, $rowsById, array $d, bool $canCost, array &$createdProducts): array
    {
        $row = $rowsById->get((int) ($d['row_id'] ?? 0));
        if ($row === null) {
            return ['row_id' => $d['row_id'] ?? null, 'status' => 'error', 'error' => __('catalog.errors.NOT_FOUND')];
        }
        if ($row->status === 'created') {
            return ['row_id' => $row->id, 'status' => 'created', 'product_id' => $row->product_id, 'skipped' => 'already_created'];
        }

        $sku = trim((string) ($d['sku'] ?? $row->sku ?? ''));
        if ($sku === '') {
            return $this->fail($row, $d, __('catalog.errors.INCOMPLETE_PRODUCT'));
        }

        // Revalidate duplication at apply time — never overwrite an existing record.
        if ($this->importer->duplicateTarget($sku) !== null) {
            $row->forceFill(['review_state' => 'skipped_match', 'status' => 'skipped'])->save();
            $this->markSeen($row->source_ref, $sku, $row->tab_code, 'match', $import->id);

            return ['row_id' => $row->id, 'sku' => $sku, 'status' => 'skipped_match'];
        }

        $category = isset($d['category_id']) && $d['category_id'] !== '' ? Category::query()->find((int) $d['category_id']) : null;
        if ($category === null) {
            return $this->fail($row, $d, __('catalog.errors.TABAM_CATEGORY_UNMAPPED'));
        }

        $brandId = null;
        if (($d['brand_id'] ?? null) !== null && $d['brand_id'] !== '') {
            $brand = Brand::query()->find((int) $d['brand_id']);
            if ($brand === null) {
                return $this->fail($row, $d, __('catalog.errors.TABAM_BRAND_UNMAPPED'));
            }
            $brandId = $brand->id;
        }

        $priced = $this->resolveMoney($d, $canCost);
        if (is_string($priced)) {
            return $this->fail($row, $d, $priced);
        }

        $fields = [
            'sku' => $sku,
            'name_hy' => $this->clampName($d['name_hy'] ?? $row->payload['fields']['name_hy'] ?? $this->meta($row, 'description_hy') ?? $sku),
            'name_ru' => $this->clampName($d['name_ru'] ?? $row->payload['fields']['name_ru'] ?? $this->meta($row, 'description_ru') ?? $sku),
            'manufacturerModel' => $sku,
            'category_id' => (string) $category->id,
            'brand_id' => $brandId !== null ? (string) $brandId : '',
            'sourceUrl' => (string) ($row->source_ref ?? ''),
            'price' => $priced['price'],
            'costPrice' => $priced['cost'],
        ];
        $descHy = (string) ($d['description_hy'] ?? $this->meta($row, 'description_hy') ?? '');
        $descRu = (string) ($d['description_ru'] ?? $this->meta($row, 'description_ru') ?? $descHy);
        if ($descHy !== '') {
            $fields['description_hy'] = $descHy;
        }
        if ($descRu !== '') {
            $fields['description_ru'] = $descRu;
        }

        try {
            $product = DB::transaction(function () use ($row, $actor, $fields, $sku) {
                $product = $this->importer->createDraftProduct($row, $actor, ['fields' => $fields, 'attributes' => []]);
                $row->forceFill(['product_id' => $product->id, 'sku' => $sku, 'status' => 'created', 'review_state' => 'eligible'])->save();

                return $product;
            });
        } catch (Throwable $e) {
            return $this->fail($row, $d, $e->getMessage());
        }

        $createdProducts[(int) $row->id] = (int) $product->id;
        $media = $this->ingestMedia($product, null, $actor, $d['images'] ?? ($this->meta($row, 'images') ?? []));

        $this->markSeen($row->source_ref, $sku, $row->tab_code, 'created', $import->id);

        return ['row_id' => $row->id, 'sku' => $sku, 'status' => 'created', 'product_id' => (string) $product->id, 'internal_code' => $product->internalCode(), 'media' => $media];
    }

    /**
     * @param  \Illuminate\Support\Collection<int, ProductImportRow>  $rowsById
     * @param  array<string, mixed>  $d
     * @param  array<int, int>  $createdProducts
     * @return array<string, mixed>
     */
    private function applyVariant(User $actor, ProductImport $import, $rowsById, array $d, bool $canCost, array $createdProducts): array
    {
        $row = $rowsById->get((int) ($d['row_id'] ?? 0));
        if ($row === null) {
            return ['row_id' => $d['row_id'] ?? null, 'status' => 'error', 'error' => __('catalog.errors.NOT_FOUND')];
        }
        if ($row->status === 'created') {
            return ['row_id' => $row->id, 'status' => 'variant_created', 'variant_id' => $row->variant_id, 'skipped' => 'already_created'];
        }

        $sku = trim((string) ($d['sku'] ?? $row->sku ?? ''));
        if ($sku === '') {
            return $this->fail($row, $d, __('catalog.errors.INCOMPLETE_PRODUCT'));
        }
        if ($this->importer->duplicateTarget($sku) !== null) {
            $row->forceFill(['review_state' => 'skipped_match', 'status' => 'skipped'])->save();
            $this->markSeen($row->source_ref, $sku, $row->tab_code, 'match', $import->id);

            return ['row_id' => $row->id, 'sku' => $sku, 'status' => 'skipped_match'];
        }

        $parentId = $createdProducts[(int) ($d['parent_import_row_id'] ?? 0)] ?? (isset($d['parent_product_id']) ? (int) $d['parent_product_id'] : null);
        if ($parentId === null) {
            return $this->fail($row, $d, __('catalog.errors.TABAM_PARENT_UNCONFIRMED'));
        }
        $parent = Product::query()->find($parentId);
        if ($parent === null) {
            return $this->fail($row, $d, __('catalog.errors.TABAM_PARENT_UNCONFIRMED'));
        }
        // The importer is held to the SAME parent eligibility rules as the admin form
        // and the conversion dialog: no archived family, no nested variant family.
        $parentBlockers = VariantParentRules::blockers($parent);
        if ($parentBlockers !== []) {
            return $this->fail($row, $d, (string) __('catalog.errors.'.$parentBlockers[0]));
        }

        // Attaching to an already-published parent could expose it or move its
        // price — stage the row instead unless it is one of our safe drafts.
        if ($parent->isPublished() && ! ($d['confirm_active_parent'] ?? false)) {
            $row->forceFill(['review_state' => 'needs_review', 'parent_sku' => (string) $parent->sku])
                ->save();

            return ['row_id' => $row->id, 'sku' => $sku, 'status' => 'staged', 'reason' => __('catalog.errors.TABAM_PARENT_ACTIVE_STAGED')];
        }

        $priced = $this->resolveMoney($d, $canCost);
        if (is_string($priced)) {
            return $this->fail($row, $d, $priced);
        }
        $variantPriceMinor = MoneyParser::toMinor($priced['price']) ?? 0;
        $baseMinor = (int) ($parent->base_price_minor ?? 0);
        $color = (string) ($d['color_hy'] ?? $this->meta($row, 'color_hy') ?? '');

        try {
            $variant = DB::transaction(function () use ($row, $actor, $parent, $sku, $color, $variantPriceMinor, $baseMinor, $priced) {
                $variant = $this->variants->handle($actor, $parent, null, [
                    'sku' => $sku,
                    'color' => $color !== '' ? $color : null,
                    'combination' => array_filter(['color' => $color !== '' ? $color : null]),
                    'priceDelta' => $this->major($variantPriceMinor - $baseMinor),
                    'cost' => $canCost ? $priced['cost'] : null,
                    'isActive' => false,   // drafts only; activation is a separate operator verb
                ]);
                $row->forceFill(['variant_id' => $variant->id, 'product_id' => $parent->id, 'parent_sku' => (string) $parent->sku, 'sku' => $sku, 'status' => 'created', 'review_state' => 'eligible'])->save();

                return $variant;
            });
        } catch (ApiException $e) {
            return $this->fail($row, $d, $e->getMessage());
        } catch (Throwable $e) {
            return $this->fail($row, $d, $e->getMessage());
        }

        $media = $this->ingestMedia($parent, $variant->id, $actor, $d['images'] ?? ($this->meta($row, 'images') ?? []));
        $this->markSeen($row->source_ref, $sku, $row->tab_code, 'created', $import->id);

        return ['row_id' => $row->id, 'sku' => $sku, 'status' => 'variant_created', 'variant_id' => (string) $variant->id, 'product_id' => (string) $parent->id, 'media' => $media];
    }

    /**
     * Resolve + validate money at apply time using the server authority.
     *
     * @return array{cost: string|null, price: string}|string  priced map, or an error message
     */
    private function resolveMoney(array $d, bool $canCost): array|string
    {
        $cost = isset($d['cost']) && $d['cost'] !== '' ? (string) $d['cost'] : null;
        $price = isset($d['price']) && $d['price'] !== '' ? (string) $d['price'] : null;

        if ($cost !== null && ! $canCost) {
            return __('catalog.errors.TABAM_COST_FORBIDDEN'); // masked: cannot write cost without permission
        }

        $costMinor = $cost !== null ? MoneyParser::toMinor($cost) : null;
        if ($price === null) {
            // Derive the price from the cost + configured markup, or refuse.
            if ($costMinor === null) {
                return __('catalog.errors.TABAM_PRICE_UNREPRESENTABLE');
            }
            $markup = (int) config('lumex.catalog.tabam.markup_percent', 40);
            $costMoney = \App\Domain\Money::fromMinorUnits($costMinor);
            $price = $costMoney->add($costMoney->percentOf($markup * 100))->toString();
        }

        $priceMinor = MoneyParser::toMinor($price);
        if ($priceMinor === null || $priceMinor <= 0) {
            return __('catalog.errors.TABAM_PRICE_UNREPRESENTABLE');
        }
        if ($cost !== null && $costMinor === null) {
            return __('catalog.errors.TABAM_PRICE_UNREPRESENTABLE');
        }

        return ['cost' => $cost, 'price' => $price];
    }

    /**
     * Pull permitted images through the guarded reader and the existing media
     * pipeline. A failed/forbidden image is reported, never fabricated.
     *
     * @param  list<string>  $urls
     * @return array{attached: int, missing: list<string>}
     */
    private function ingestMedia(Product $product, ?int $variantId, User $actor, array $urls): array
    {
        $attached = 0;
        $missing = [];
        $maxKb = (int) config('lumex.catalog.tabam.media_max_kb', 8192);

        foreach (array_slice(array_values($urls), 0, 12) as $url) {
            if (! is_string($url) || $url === '') {
                continue;
            }
            try {
                $bytes = $this->guard->fetchImage($url, $maxKb * 1024);
                $ext = match (true) {
                    str_contains($bytes['content_type'], 'png') => 'png',
                    str_contains($bytes['content_type'], 'webp') => 'webp',
                    str_contains($bytes['content_type'], 'gif') => 'gif',
                    default => 'jpg',
                };
                $tmp = 'tabam/'.(string) Str::uuid().'.'.$ext;
                Storage::disk('private')->put($tmp, $bytes['body']);
                $abs = Storage::disk('private')->path($tmp);
                $file = new UploadedFile($abs, basename($tmp), $bytes['content_type'], null, true);
                $this->images->handle($actor, $product, [
                    'file' => $file,
                    'variantId' => $variantId,
                    'type' => $variantId === null ? 'gallery' : 'variant',
                    'sourceUrl' => $url,
                ]);
                @unlink($abs);
                Storage::disk('private')->delete($tmp);
                $attached++;
            } catch (Throwable) {
                $missing[] = $url;
            }
        }

        return ['attached' => $attached, 'missing' => $missing];
    }

    private function major(int $minor): string
    {
        return number_format($minor / 100, 2, '.', '');
    }

    /**
     * Product names are bounded by the translation column width; an overlong
     * source title is clamped, never rejected silently.
     */
    private function clampName(mixed $value): string
    {
        return mb_substr(trim((string) $value), 0, 220);
    }

    /**
     * @param  array<string, mixed>  $d
     * @return array<string, mixed>
     */
    private function fail(ProductImportRow $row, array $d, string $message): array
    {
        $row->forceFill(['status' => 'invalid', 'errors' => [$message]])->save();

        return ['row_id' => $row->id, 'sku' => $d['sku'] ?? $row->sku, 'status' => 'error', 'error' => $message];
    }

    private function markSeen(?string $url, ?string $sku, ?string $tabCode, string $state, int $importId): void
    {
        if ($url === null || $url === '') {
            return;
        }
        TabamSeen::query()->updateOrCreate(['source_url' => $url], ['sku' => $sku, 'tab_code' => $tabCode, 'state' => $state, 'product_import_id' => $importId]);
    }

    /**
     * @return mixed
     */
    private function meta(ProductImportRow $row, string $key)
    {
        return $row->payload['meta'][$key] ?? null;
    }
}
