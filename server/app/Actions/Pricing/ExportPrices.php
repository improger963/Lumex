<?php

namespace App\Actions\Pricing;

use App\Domain\Money;
use App\Enums\AuditEvent;
use App\Enums\PriceListType;
use App\Events\PricingEvent;
use App\Models\PriceListItem;
use App\Models\Product;
use App\Models\User;
use App\Models\VolumePriceTier;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * Authorized price export (Backend V5 §31).
 *
 * Streams a LUMEX price sheet (CSV/JSON) shaped to round-trip through the price
 * importer: one row per stored base price, price-list item or volume ladder step,
 * addressed by durable SKU / variant-SKU (never DB ids). Confidential cost is
 * appended ONLY when the caller holds products.costPrice — the server decides, the
 * client cannot opt in — and every cell passes a spreadsheet formula-injection
 * guard so a crafted value cannot execute on open. No credentials or customer
 * PII are emitted; rows are capped by config. The export itself is audited (§31:
 * "protect confidential price exports"), never the individual row contents.
 */
final class ExportPrices
{
    private const HEADERS = [
        'sku', 'variant_sku', 'price_list', 'selling_price', 'wholesale_price',
        'vip_price', 'tier_min_qty', 'tier_percent', 'tier_price', 'effective_from', 'effective_to',
    ];

    /**
     * @param  array<string, mixed>  $filters  priceList (code), categoryId, brandId, q
     * @return array{filename: string, mime: string, content: string, rows: int}
     */
    public function handle(User $actor, array $filters, string $format = 'csv'): array
    {
        $withCost = $actor->canPermission('products.costPrice');
        $max = (int) config('lumex.catalog.export_max_rows', 50000);
        $listCode = isset($filters['priceList']) && $filters['priceList'] !== '' ? (string) $filters['priceList'] : null;

        $rows = [];

        // 1. Stored base (selling) prices — one row per product.
        $products = $this->products($filters, $max);
        foreach ($products as $p) {
            $row = array_fill_keys(self::HEADERS, '');
            $row['sku'] = $this->guard((string) $p->sku);
            if ($p->base_price_minor !== null) {
                $row['selling_price'] = $this->major((int) $p->base_price_minor);
            }
            if ($withCost) {
                $row['cost_price'] = $p->cost_price_minor !== null ? $this->major((int) $p->cost_price_minor) : '';
            }
            $rows[] = $row;
        }

        // 2. Price-list items — routed into the column that matches the list type.
        $items = PriceListItem::query()
            ->with(['list:id,code,type', 'product:id,sku', 'variant:id,sku,product_id'])
            ->when($listCode !== null, fn ($q) => $q->whereHas('list', fn ($l) => $l->where('code', $listCode)))
            ->limit($max)
            ->get();

        $costBySku = $withCost ? $products->pluck('cost_price_minor', 'sku')->all() : [];

        foreach ($items as $it) {
            if ($it->list === null) {
                continue;
            }
            $row = $this->sellableRow($it->sellable_type, $it->product?->sku, $it->variant?->sku, $costBySku, $withCost);
            $row['price_list'] = $this->guard((string) $it->list->code);
            $column = match ($it->list->type) {
                PriceListType::Wholesale => 'wholesale_price',
                PriceListType::Vip => 'vip_price',
                default => 'selling_price',
            };
            $row[$column] = $this->major((int) $it->unit_price_minor);
            $row['effective_from'] = $it->valid_from?->toDateString() ?? '';
            $row['effective_to'] = $it->valid_to?->toDateString() ?? '';
            $rows[] = $row;
        }

        // 3. Volume ladder steps.
        $tiers = VolumePriceTier::query()
            ->with(['list:id,code', 'product:id,sku', 'variant:id,sku,product_id'])
            ->when($listCode !== null, fn ($q) => $q->whereHas('list', fn ($l) => $l->where('code', $listCode)))
            ->limit($max)
            ->get();

        foreach ($tiers as $t) {
            if ($t->list === null) {
                continue;
            }
            $row = $this->sellableRow($t->sellable_type, $t->product?->sku, $t->variant?->sku, $costBySku, $withCost);
            $row['price_list'] = $this->guard((string) $t->list->code);
            $row['tier_min_qty'] = (string) rtrim(rtrim((string) $t->min_qty, '0'), '.');
            $row['tier_percent'] = $t->percent !== null ? (string) $t->percent : '';
            $row['tier_price'] = $t->unit_price_minor !== null ? $this->major((int) $t->unit_price_minor) : '';
            $rows[] = $row;
        }

        event(new PricingEvent(
            audit: AuditEvent::PriceExported,
            broadcastType: 'price_export.completed',
            entityIds: [],
            actor: $actor,
            targetType: 'price_export',
            targetId: null,
            auditMeta: ['format' => $format, 'rows' => count($rows), 'withCost' => $withCost],
            adminOnly: true,
            requestId: (string) request()->attributes->get('lumex_request_id'),
        ));

        $headers = $withCost ? [...self::HEADERS, 'cost_price'] : self::HEADERS;
        $filename = sprintf('%s-%s.%s', (string) __('pricing.export.filename'), Str::slug(now()->toDateString()), $format === 'json' ? 'json' : 'csv');

        return $format === 'json'
            ? ['filename' => $filename, 'mime' => 'application/json', 'content' => (string) json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), 'rows' => count($rows)]
            : ['filename' => $filename, 'mime' => 'text/csv', 'content' => $this->toCsv($rows, $headers), 'rows' => count($rows)];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return Collection<int, Product>
     */
    private function products(array $filters, int $max): Collection
    {
        return Product::query()
            ->when(isset($filters['categoryId']), fn ($q) => $q->where('category_id', (int) $filters['categoryId']))
            ->when(isset($filters['brandId']), fn ($q) => $q->where('brand_id', (int) $filters['brandId']))
            ->when(isset($filters['q']) && $filters['q'] !== '', fn ($q) => $q->where('sku', 'like', '%'.$filters['q'].'%'))
            ->whereNotNull('base_price_minor')
            ->orderBy('id')
            ->limit($max)
            ->get();
    }

    /**
     * @param  array<string, int|null>  $costBySku
     * @return array<string, string>
     */
    private function sellableRow(?string $type, ?string $productSku, ?string $variantSku, array $costBySku, bool $withCost): array
    {
        $row = array_fill_keys(self::HEADERS, '');
        $row['sku'] = $this->guard((string) $productSku);
        if ($type === 'variant' && $variantSku !== null) {
            $row['variant_sku'] = $this->guard((string) $variantSku);
        }
        if ($withCost) {
            $cost = $costBySku[$productSku] ?? null;
            $row['cost_price'] = $cost !== null ? $this->major((int) $cost) : '';
        }

        return $row;
    }

    private function major(int $minor): string
    {
        return Money::fromMinorUnits($minor)->toString();
    }

    /**
     * @param  list<array<string, string>>  $rows
     * @param  list<string>  $headers
     */
    private function toCsv(array $rows, array $headers): string
    {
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
     * Spreadsheet formula-injection guard: neutralise a leading =, +, -, @ or a
     * control character so a crafted cell cannot execute on open.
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
