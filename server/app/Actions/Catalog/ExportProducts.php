<?php

namespace App\Actions\Catalog;

use App\Enums\AuditEvent;
use App\Events\CatalogEvent;
use App\Models\Product;
use App\Models\User;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Support\Str;

/**
 * Authorized product export (V3 §20).
 *
 * Produces a LUMEX-compatible CSV (or JSON) for a filtered selection or the whole
 * catalog. Confidential commercial fields (cost price, source refs, internal
 * identifiers) are included ONLY when the caller holds products.costPrice — the
 * server decides, the client cannot opt in (§20). Spreadsheet formula injection is
 * neutralised by prefixing any cell that begins with = + - @ or a control char.
 * No credentials or customer data are ever emitted; rows are capped by config.
 */
final class ExportProducts
{
    private const HEADERS = [
        'internal_code', 'sku', 'slug', 'name_hy', 'name_ru', 'description_hy', 'description_ru',
        'manufacturer_model', 'barcode', 'gtin', 'category', 'brand', 'unit',
        'price', 'status', 'featured', 'specs',
    ];

    public function __construct(private readonly CatalogQueryService $query) {}

    /**
     * @param  array<string, mixed>  $filters
     * @return array{filename: string, mime: string, content: string, rows: int}
     */
    public function handle(User $actor, array $filters, string $format = 'csv', array $ids = []): array
    {
        $withCost = $actor->canPermission('products.costPrice');
        $max = (int) config('lumex.catalog.export_max_rows', 50000);

        $base = $this->query->count($filters, false);
        $paginator = $this->query->paginate($filters, false, min($max, max(1, $base)) ?: 1);

        $products = $ids !== []
            ? Product::query()->with(['translations', 'category:id,slug', 'brand:id,name', 'attributeValues.attribute.translations'])->whereIn('id', $ids)->limit($max)->get()
            : collect($paginator->items());

        $rows = $products->map(fn (Product $p) => $this->row($p, $withCost))->all();

        // Audit the export itself (§15 / §20) — never the row contents.
        event(new CatalogEvent(
            audit: AuditEvent::ProductExported,
            broadcastType: 'export.completed',
            entityIds: [],
            actor: $actor,
            targetType: 'export',
            targetId: null,
            auditMeta: ['format' => $format, 'rows' => count($rows), 'withCost' => $withCost],
            adminOnly: true,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));

        $filename = sprintf('%s-%s.%s', (string) __('catalog.export.filename'), Str::slug(now()->toDateString()), $format === 'json' ? 'json' : 'csv');

        return $format === 'json'
            ? ['filename' => $filename, 'mime' => 'application/json', 'content' => (string) json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), 'rows' => count($rows)]
            : ['filename' => $filename, 'mime' => 'text/csv', 'content' => $this->toCsv($rows, $withCost), 'rows' => count($rows)];
    }

    /**
     * @return array<string, string>
     */
    private function row(Product $p, bool $withCost): array
    {
        $specs = $p->relationLoaded('attributeValues')
            ? $p->attributeValues
                ->filter(fn ($av) => $av->relationLoaded('attribute'))
                ->map(fn ($av) => $av->attribute->code.'='.$this->plain($av))
                ->implode(';')
            : '';

        $row = [
            // The permanent, admin-only internal code (Product::internalCode()) —
            // always present, never editable, never reused. Distinct from `sku`
            // below, which is the manufacturer's own article number.
            'internal_code' => $this->guard($p->internalCode()),
            'sku' => $this->guard($p->sku),
            'slug' => $this->guard($p->slug),
            'name_hy' => $this->guard((string) $p->translationValue('name', 'hy')),
            'name_ru' => $this->guard((string) $p->translationValue('name', 'ru')),
            'description_hy' => $this->guard((string) $p->translationValue('description', 'hy')),
            'description_ru' => $this->guard((string) $p->translationValue('description', 'ru')),
            'manufacturer_model' => $this->guard((string) $p->manufacturer_model),
            'barcode' => $this->guard((string) $p->barcode),
            'gtin' => $this->guard((string) $p->gtin),
            'category' => $this->guard((string) ($p->relationLoaded('category') ? $p->category?->slug : '')),
            'brand' => $this->guard((string) ($p->relationLoaded('brand') ? $p->brand?->name : '')),
            'unit' => $this->guard((string) $p->unit),
            'price' => $p->base_price_minor !== null ? number_format($p->base_price_minor / 100, 2, '.', '') : '',
            'status' => $p->status->value,
            'featured' => $p->is_featured ? '1' : '0',
            'specs' => $this->guard($specs),
        ];

        if ($withCost) {
            $row['cost_price'] = $p->cost_price_minor !== null ? number_format($p->cost_price_minor / 100, 2, '.', '') : '';
            $row['source_refs'] = $this->guard((string) json_encode($p->source_refs, JSON_UNESCAPED_UNICODE));
        }

        return $row;
    }

    private function plain(mixed $av): string
    {
        foreach (['value_text', 'value_number', 'value_bool', 'value_option_id', 'value_multi'] as $col) {
            if (! empty($av->{$col})) {
                return is_array($av->{$col}) ? implode(',', $av->{$col}) : (string) $av->{$col};
            }
        }

        return '';
    }

    /**
     * @param  list<array<string, string>>  $rows
     */
    private function toCsv(array $rows, bool $withCost): string
    {
        $headers = $withCost ? [...self::HEADERS, 'cost_price', 'source_refs'] : self::HEADERS;
        $out = fopen('php://temp', 'rb+');
        fwrite($out, "\xEF\xBB\xBF"); // UTF-8 BOM so Excel reads Armenian/Russian correctly
        fputcsv($out, $headers, ',', '"', '\\');
        foreach ($rows as $row) {
            fputcsv($out, array_map(static fn ($h) => $row[$h] ?? '', $headers), ',', '"', '\\');
        }
        rewind($out);
        $csv = (string) stream_get_contents($out);
        fclose($out);

        return $csv;
    }

    /**
     * Spreadsheet formula-injection guard (§20): neutralise leading =, +, -, @
     * and control characters so a crafted cell cannot execute on open.
     */
    private function guard(string $value): string
    {
        if ($value === '') {
            return '';
        }
        if (preg_match('/^[=+\-@\x09\x0d]/u', $value) === 1) {
            return "'".$value;
        }

        return $value;
    }
}
