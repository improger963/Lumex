<?php

namespace App\Http\Resources;

use App\Models\ProductImport;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Product import job projection (§19). Exposes progress + row-level error
 * counts. The uploaded file path and column map are admin-only internals.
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

        return [
            'id' => (string) $i->id,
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
        ];
    }
}
