<?php

namespace App\Http\Resources;

use App\Models\ProductImport;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Import job projection (§19 / §27). Exposes progress + row-level error
 * counts for both product and inventory imports. When the `rows` relation is
 * loaded (a single-import poll/preview) the per-row validation report is
 * included so a failed line is debuggable without re-uploading. The uploaded
 * file path and column map are admin-only internals and never exposed.
 *
 * @mixin ProductImport
 */
final class ProductImportResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ProductImport $i */
        $i = $this->resource;

        return array_filter([
            'id' => (string) $i->id,
            'kind' => $i->kind ?? 'products',
            'sourceKind' => $i->source_kind ?? 'file',
            'sourceUrl' => $i->source_url ?? null,
            'warehouseId' => isset($i->warehouse_id) ? (string) $i->warehouse_id : null,
            'filename' => $i->filename,
            'format' => $i->format,
            'mode' => $i->mode,
            'status' => $i->status,
            'totalRows' => $i->total_rows,
            'processedRows' => $i->processed_rows,
            'createdRows' => $i->created_rows,
            'updatedRows' => $i->updated_rows,
            'failedRows' => $i->failed_rows,
            'summary' => $i->summary,
            'startedAt' => $i->started_at?->toIso8601String(),
            'finishedAt' => $i->finished_at?->toIso8601String(),
            'createdAt' => $i->created_at?->toIso8601String(),
            // Only present on a single-import read where rows were eager-loaded.
            'rows' => $i->relationLoaded('rows')
                ? $i->rows->map(fn ($r) => $this->row($r, $request))->all()
                : null,
        ], fn ($v) => $v !== null);
    }

    /**
     * A single row projection. For a TAB.am preview the full normalized payload +
     * provenance meta is returned so the operator can review and edit inline; the
     * confidential cost figure is present only for actors holding products.costPrice
     * (§6). For a file import only the historical status/error shape is exposed.
     *
     * @return array<string, mixed>
     */
    private function row($r, Request $request): array
    {
        $canCost = $request->user()?->canPermission('products.costPrice') ?? false;

        $base = [
            'id' => (string) $r->id,
            'rowNumber' => $r->row_number,
            'sku' => $r->sku,
            'status' => $r->status,
            'errors' => $r->errors ?? [],
        ];

        if (($r->import?->source_kind ?? null) !== 'tabam') {
            // A file dry-run preview: expose just enough of the mapped row for the
            // importer table to show what would be written, with cost masked unless
            // the actor holds products.costPrice (§6). Status/errors are always sent.
            $fields = (array) ($r->payload['fields'] ?? []);
            $base['fields'] = array_filter([
                'sku' => $fields['sku'] ?? null,
                'nameHy' => $fields['name_hy'] ?? null,
                'nameRu' => $fields['name_ru'] ?? null,
                'price' => isset($fields['price']) && is_numeric($fields['price']) ? (float) $fields['price'] : null,
                'category' => $fields['category'] ?? null,
                'brand' => $fields['brand'] ?? null,
                'cost' => $canCost && isset($fields['costPrice']) && is_numeric($fields['costPrice']) ? (float) $fields['costPrice'] : null,
            ], static fn ($v) => $v !== null);

            return $base;
        }

        $fields = (array) ($r->payload['fields'] ?? []);
        $meta = (array) ($r->payload['meta'] ?? []);

        $base['reviewState'] = $r->review_state ?? 'eligible';
        $base['sourceRef'] = $r->source_ref;
        $base['tabCode'] = $r->tab_code;
        $base['parentSku'] = $r->parent_sku;
        $base['sourceUrl'] = $meta['source_url'] ?? $fields['sourceUrl'] ?? null;
        $base['nameHy'] = $fields['name_hy'] ?? null;
        $base['nameRu'] = $fields['name_ru'] ?? null;
        $base['descriptionHy'] = $meta['description_hy'] ?? $fields['description_hy'] ?? null;
        $base['descriptionRu'] = $meta['description_ru'] ?? $fields['description_ru'] ?? null;
        $base['colorHy'] = $meta['color_hy'] ?? null;
        $base['colorRu'] = $meta['color_ru'] ?? null;
        $base['brand'] = $fields['brand'] ?? null;
        $base['images'] = $meta['images'] ?? [];
        $base['tabListAmd'] = $meta['tab_list_amd'] ?? null;
        $base['markupPercent'] = $meta['markup_percent'] ?? null;
        $base['note'] = $meta['note'] ?? null;
        $base['sourcePosition'] = $meta['source_position'] ?? $r->row_number;
        if ($canCost) {
            $base['cost'] = $fields['costPrice'] ?? null;
            $base['rawPrice'] = $meta['raw_price'] ?? $fields['price'] ?? null;
        }
        $base['price'] = $fields['price'] ?? null;

        return $base;
    }
}
