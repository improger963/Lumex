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
                ? $i->rows->map(fn ($r) => [
                    'rowNumber' => $r->row_number,
                    'sku' => $r->sku,
                    'status' => $r->status,
                    'errors' => $r->errors ?? [],
                ])->all()
                : null,
        ], fn ($v) => $v !== null);
    }
}
