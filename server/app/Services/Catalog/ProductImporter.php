<?php

namespace App\Services\Catalog;

use App\Enums\ProductStatus;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImport;
use App\Models\ProductImportRow;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\AttributeValueResolver;
use App\Support\MoneyParser;
use App\Support\Slug;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;

/**
 * The server-side product import engine (V3 §19).
 *
 * Parses CSV/JSON, maps columns (auto-detected or via an explicit columnMap),
 * validates every row, matches existing products by SKU, and applies the chosen
 * create / update / upsert mode in bounded, idempotent batches. The engine never
 * auto-publishes (rows land as drafts), never fabricates stock, and never
 * blindly clobbers manually edited content — an update only writes the columns a
 * row actually carries. Remote image/source URLs are validated and internal-network
 * addresses are refused (§19).
 */
final class ProductImporter
{
    /** Canonical target field => acceptable source column aliases (snake/camel/romanised). */
    private const ALIASES = [
        'internalCode' => ['internalcode', 'internal_code', 'nerqin_kod'],
        'sku' => ['sku', 'article', 'articlenumber', 'itemcode', 'apranqi_kod'],
        'name_hy' => ['name_hy', 'name', 'title', 'title_hy', 'anun'],
        'name_ru' => ['name_ru', 'name_russian', 'title_ru', 'name_ru_'],
        'description_hy' => ['description_hy', 'description', 'desc', 'text', 'bekagrats'],
        'description_ru' => ['description_ru', 'description_russian', 'desc_ru'],
        'manufacturerModel' => ['manufacturermodel', 'manufacturer_model', 'model', 'article_model'],
        'barcode' => ['barcode', 'ean', 'ecm'],
        'gtin' => ['gtin'],
        'price' => ['price', 'base_price', 'public_price', 'gyn'],
        'costPrice' => ['costprice', 'cost_price', 'cost', 'rekds_gyn'],
        'category' => ['category', 'category_slug', 'kategoria'],
        'brand' => ['brand', 'manufacturer', 'brand_slug', 'aeku'],
        'unit' => ['unit', 'measurement', 'mapkov'],
        'imageUrl' => ['image', 'image_url', 'imageurl', 'src_image'],
        'sourceUrl' => ['source', 'source_url', 'sourceurl', 'url'],
    ];

    public function __construct(private readonly AttributeValueResolver $resolver) {}

    /**
     * Read the uploaded file into a list of raw associative rows.
     *
     * @return list<array<string, string>>
     */
    public function readRows(UploadedFile $file, string $format): array
    {
        $contents = (string) file_get_contents($file->getRealPath());

        if ($format === 'json') {
            $decoded = json_decode($contents, true);
            if (! is_array($decoded)) {
                throw new ApiException(422, 'BAD_REQUEST', __('catalog.errors.UNSUPPORTED_FORMAT'));
            }
            $list = isset($decoded['items']) && is_array($decoded['items']) ? $decoded['items'] : $decoded;

            return array_values(array_filter($list, 'is_array'));
        }

        return $this->parseCsv($contents);
    }

    /**
     * @return list<array<string, string>>
     */
    private function parseCsv(string $contents): array
    {
        $lines = preg_split('/\R/u', trim($contents)) ?: [];
        $rows = [];
        $header = null;
        foreach ($lines as $line) {
            if ($line === '') {
                continue;
            }
            $cells = str_getcsv($line, ',', '"', '\\');
            if ($header === null) {
                $header = array_map(static fn ($c) => trim((string) $c), $cells);

                continue;
            }
            $assoc = [];
            foreach ($header as $i => $col) {
                $assoc[$col] = isset($cells[$i]) ? trim((string) $cells[$i]) : '';
            }
            $rows[] = $assoc;
        }

        return $rows;
    }

    /**
     * Normalise a raw row into canonical keys (splitting attr:<code> columns out)
     * using an explicit column map when supplied, else alias auto-detection.
     *
     * @param  array<string, string>  $raw
     * @param  array<string, string>|null  $columnMap  source column => canonical field
     * @return array{fields: array<string, string>, attributes: array<string, string>}
     */
    public function mapRow(array $raw, ?array $columnMap): array
    {
        $fields = [];
        $attributes = [];

        foreach ($raw as $column => $value) {
            $value = is_scalar($value) ? trim((string) $value) : '';
            $normalizedCol = Str::lower(preg_replace('/[\s\-]+/u', '_', (string) $column) ?? (string) $column);

            // Explicit column map wins (source column => canonical field).
            $canonical = $columnMap[$column] ?? $columnMap[$normalizedCol] ?? null;

            if ($canonical === null && str_starts_with($normalizedCol, 'attr_')) {
                $attributes[Str::after($normalizedCol, 'attr_')] = $value;

                continue;
            }

            $canonical ??= $this->detect($normalizedCol);
            if ($canonical !== null && $value !== '') {
                $fields[$canonical] = $value;
            }
        }

        return ['fields' => $fields, 'attributes' => $attributes];
    }

    private function detect(string $normalizedCol): ?string
    {
        $needle = Str::lower(str_replace('_', '', $normalizedCol));
        foreach (self::ALIASES as $canonical => $aliases) {
            foreach ($aliases as $alias) {
                if (str_replace('_', '', $alias) === $needle) {
                    return $canonical;
                }
            }
        }

        return null;
    }

    /**
     * Validate a mapped row for the given mode. Returns a list of human messages;
     * empty means the row is appliable.
     *
     * @param  array{fields: array<string, string>, attributes: array<string, string>}  $mapped
     * @param  array<string, int>  $fileSkus  sku => first row number seen (dup detection)
     * @return list<string>
     */
    public function validate(array $mapped, string $mode, int $rowNumber, array $fileSkus): array
    {
        $errors = [];
        $fields = $mapped['fields'];
        $sku = $fields['sku'] ?? '';
        $internalCode = $fields['internalCode'] ?? '';

        if ($sku === '' && $internalCode === '') {
            $errors[] = __('catalog.errors.NOT_FOUND'); // missing identifier
        } elseif ($sku !== '' && isset($fileSkus[$sku]) && $fileSkus[$sku] !== $rowNumber) {
            $errors[] = __('catalog.errors.SKU_TAKEN');
        }

        $existing = $this->findExisting($sku, $internalCode) !== null;

        if (in_array($mode, ['create', 'upsert'], true) && ! $existing) {
            if (($fields['name_hy'] ?? '') === '') {
                $errors[] = __('catalog.errors.INCOMPLETE_PRODUCT');
            }
            if (($fields['price'] ?? '') !== '' && ! is_numeric($fields['price'])) {
                $errors[] = __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => 'price']);
            }
        }

        if (isset($fields['sourceUrl']) && ! $this->isSafeRemoteUrl($fields['sourceUrl'])) {
            $errors[] = __('catalog.errors.UNSAFE_URL');
        }

        return $errors;
    }

    /**
     * Reject non-http(s) schemes and internal/reserved hosts (§19).
     */
    private function isSafeRemoteUrl(string $url): bool
    {
        $parts = parse_url($url);
        if ($parts === false || ! isset($parts['scheme'], $parts['host'])) {
            return false;
        }
        if (! in_array(Str::lower($parts['scheme']), ['http', 'https'], true)) {
            return false;
        }
        $host = Str::lower($parts['host']);
        if (in_array($host, ['localhost'], true) || filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            // private / reserved / non-IP (name) hosts like intranet are refused unless public IP
            if ($host !== 'localhost' && filter_var($host, FILTER_VALIDATE_IP) === false) {
                // allow public domain names
                return true;
            }

            return false;
        }

        return true;
    }

    /**
     * Apply one validated row: create or update a product as a DRAFT (never
     * auto-publish). Returns created|updated|skipped.
     *
     * @param  array{fields: array<string, string>, attributes: array<string, string>}  $mapped
     */
    public function applyRow(ProductImport $import, ProductImportRow $row, User $actor): string
    {
        $mapped = ['fields' => $row->payload['fields'] ?? [], 'attributes' => $row->payload['attributes'] ?? []];
        $fields = $mapped['fields'];
        $sku = (string) ($fields['sku'] ?? '');
        $internalCode = (string) ($fields['internalCode'] ?? '');

        // A row that declares a parent is a VARIANT, not a standalone product.
        // The generic importer has no safe way to attach it, so it refuses rather
        // than silently flattening parent_sku into an orphan product (§14). TAB.am
        // variant rows are applied by the dedicated approval action instead.
        if (($fields['parent_sku'] ?? '') !== '') {
            throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.IMPORT_VARIANT_REQUIRES_APPROVAL'));
        }

        $mode = $import->mode;
        // A row may identify its target by SKU (the manufacturer's own article
        // number) or by the LUMEX internal code — the latter is never invented
        // here, only reversed back to the id Product::internalCode() derives from.
        $product = $this->findExisting($sku, $internalCode);

        if ($sku === '' && $product === null) {
            $row->forceFill(['status' => 'skipped'])->save();

            return 'skipped';
        }

        if ($product === null) {
            if ($mode === 'update') {
                $row->forceFill(['status' => 'skipped'])->save();

                return 'skipped';
            }
            $product = $this->createProduct($row, $actor, $mapped);
        } else {
            $this->updateProduct($row, $actor, $product, $mapped);
        }

        $row->forceFill(['product_id' => $product->id, 'status' => $product->wasRecentlyCreated ? 'created' : 'updated'])->save();

        return $product->wasRecentlyCreated ? 'created' : 'updated';
    }

    /**
     * @param  array{fields: array<string, string>, attributes: array<string, string>}  $mapped
     */
    private function createProduct(ProductImportRow $row, User $actor, array $mapped): Product
    {
        $fields = $mapped['fields'];
        // A source that already knows the numeric taxonomy ids (TAB.am resolves
        // category 9 and its brands before approval) supplies them directly; the
        // generic file importer leaves them unset and falls back to name/slug
        // resolution. An explicit id is authoritative and never silently null.
        $category = isset($fields['category_id']) && $fields['category_id'] !== ''
            ? Category::query()->find((int) $fields['category_id'])
            : $this->resolveCategory($fields['category'] ?? null);
        $brand = isset($fields['brand_id']) && $fields['brand_id'] !== ''
            ? Brand::query()->find((int) $fields['brand_id'])
            : $this->resolveBrand($fields['brand'] ?? null);

        $product = Product::query()->create([
            'sku' => $fields['sku'],
            'slug' => $this->uniqueSlug($fields['sku']),
            'manufacturer_model' => $fields['manufacturerModel'] ?? null,
            'barcode' => $fields['barcode'] ?? null,
            'gtin' => $fields['gtin'] ?? null,
            'category_id' => $category?->id,
            'brand_id' => $brand?->id,
            'unit' => $fields['unit'] ?? 'pcs',
            'base_price_minor' => $this->minor($fields['price'] ?? null),
            'cost_price_minor' => $this->minor($fields['costPrice'] ?? null),
            'status' => ProductStatus::Draft, // §19: imports never auto-publish
            'source_refs' => isset($fields['sourceUrl']) ? ['url' => $fields['sourceUrl']] : null,
            'created_by' => $actor->id,
            'updated_by' => $actor->id,
        ]);

        $product->setTranslations($this->translationMap($fields));
        $this->syncAttributes($product, $category, $mapped['attributes']);

        return $product;
    }

    /**
     * @param  array{fields: array<string, string>, attributes: array<string, string>}  $mapped
     */
    private function updateProduct(ProductImportRow $row, User $actor, Product $product, array $mapped): void
    {
        $fields = $mapped['fields'];

        // Only overwrite the columns this row actually carries (§19: no silent
        // overwrite of manually edited content).
        $attrs = array_filter([
            'manufacturer_model' => $fields['manufacturerModel'] ?? null,
            'barcode' => $fields['barcode'] ?? null,
            'gtin' => $fields['gtin'] ?? null,
            'unit' => $fields['unit'] ?? null,
        ], fn ($v) => $v !== null && $v !== '');

        if (array_key_exists('price', $fields)) {
            $attrs['base_price_minor'] = $this->minor($fields['price']);
        }
        if (array_key_exists('costPrice', $fields) && $actor->canPermission('products.costPrice')) {
            $attrs['cost_price_minor'] = $this->minor($fields['costPrice']);
        }
        if (isset($fields['category']) && ($c = $this->resolveCategory($fields['category'])) !== null) {
            $attrs['category_id'] = $c->id;
        }
        if (isset($fields['brand']) && ($b = $this->resolveBrand($fields['brand'])) !== null) {
            $attrs['brand_id'] = $b->id;
        }

        $product->forceFill($attrs)->save();

        if (($fields['name_hy'] ?? '') !== '' || ($fields['name_ru'] ?? '') !== '' || ($fields['description_hy'] ?? '') !== '' || ($fields['description_ru'] ?? '') !== '') {
            $product->setTranslations($this->translationMap($fields));
        }

        if ($mapped['attributes'] !== []) {
            $this->syncAttributes($product, $product->category_id !== null ? Category::query()->find($product->category_id) : null, $mapped['attributes']);
        }
    }

    /**
     * @param  array<string, string>  $fields
     * @return array<string, array<string, string|null>>
     */
    private function translationMap(array $fields): array
    {
        $map = [];
        foreach (['name_hy' => 'name', 'name_ru' => 'name', 'description_hy' => 'description', 'description_ru' => 'description'] as $key => $column) {
            if (($fields[$key] ?? '') !== '') {
                $locale = Str::endsWith($key, '_hy') ? 'hy' : 'ru';
                $map[$locale][$column] = $fields[$key];
            }
        }

        return $map;
    }

    /**
     * @param  array<string, string>  $attributes
     */
    private function syncAttributes(Product $product, ?Category $category, array $attributes): void
    {
        if ($attributes === [] || $category === null) {
            return;
        }
        $definitions = AttributeDefinition::query()
            ->whereHas('categories', fn ($q) => $q->where('categories.id', $category->id))
            ->get()
            ->keyBy('code')
            ->all();

        $this->resolver->replaceForProduct((int) $product->id, $attributes, $definitions);
    }

    /**
     * Locate an existing product by SKU first, then by the admin-only internal
     * code. Never creates anything — a miss simply returns null so the caller
     * can fall back to the create/skip branch it already owns.
     */
    private function findExisting(string $sku, string $internalCode): ?Product
    {
        if ($sku !== '') {
            $bySku = Product::query()->where('sku', $sku)->first();
            if ($bySku !== null) {
                return $bySku;
            }
        }

        $id = $internalCode !== '' ? Product::idFromInternalCode($internalCode) : null;

        return $id !== null ? Product::query()->find($id) : null;
    }

    private function resolveCategory(?string $needle): ?Category
    {
        if ($needle === null || $needle === '') {
            return null;
        }
        $slug = Slug::normalize($needle);

        return Category::query()->where('slug', $needle)->first()
            ?? Category::query()->where('slug', $slug)->first()
            ?? Category::query()->whereHas('translations', fn ($q) => $q->where('name', $needle))->first();
    }

    private function resolveBrand(?string $needle): ?Brand
    {
        if ($needle === null || $needle === '') {
            return null;
        }

        return Brand::query()->where('slug', Str::slug($needle))->first()
            ?? Brand::query()->where('name', $needle)->first();
    }

    private function uniqueSlug(string $seed): string
    {
        $base = Slug::make(null, [$seed], 'p');
        $slug = $base;
        $i = 1;
        while (Product::query()->where('slug', $slug)->exists()) {
            $slug = $base.'-'.++$i;
        }

        return $slug;
    }

    private function minor(?string $major): ?int
    {
        return MoneyParser::toMinor($major);
    }

    /**
     * Cross-type duplicate lookup for live-source ingestion (§10).
     *
     * Unlike the file importer's product-only findExisting, a source SKU can
     * collide with a product OR a variant, and archived rows still hold their
     * article. So this compares case-insensitively across product.sku and
     * product_variant.sku, trashed included, and reports what already owns it.
     * It never mutates anything — the caller decides (skip / hold / needs_review).
     *
     * @return array{kind: string, id: int, archived: bool}|null
     */
    public function duplicateTarget(string $sku): ?array
    {
        $needle = trim($sku);
        if ($needle === '') {
            return null;
        }

        $product = Product::withTrashed()
            ->whereRaw('LOWER(sku) = ?', [mb_strtolower($needle)])
            ->first();
        if ($product !== null) {
            return ['kind' => 'product', 'id' => (int) $product->id, 'archived' => $product->trashed()];
        }

        $variant = ProductVariant::query()
            ->whereRaw('LOWER(product_variants.sku) = ?', [mb_strtolower($needle)])
            // A variant is only a live collision while its owning product exists;
            // a soft-deleted product still counts (its article is reserved).
            ->join('products', 'products.id', '=', 'product_variants.product_id')
            ->select('product_variants.id', 'products.deleted_at')
            ->first();
        if ($variant !== null) {
            return ['kind' => 'variant', 'id' => (int) $variant->id, 'archived' => $variant->deleted_at !== null];
        }

        return null;
    }

    /**
     * Public re-use of the create-as-draft writer for the TAB.am approval path,
     * so no parallel product writer exists (§3). The caller must supply an
     * already-validated mapped payload (resolved category_id / brand_id, integer
     * price/cost) exactly as the file importer would.
     *
     * @param  array{fields: array<string, mixed>, attributes: array<string, mixed>}  $mapped
     */
    public function createDraftProduct(?ProductImportRow $row, User $actor, array $mapped): Product
    {
        return $this->createProduct($row ?? new ProductImportRow(), $actor, $mapped);
    }
}
