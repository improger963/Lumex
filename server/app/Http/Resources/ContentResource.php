<?php

namespace App\Http\Resources;

use App\Models\ContentRecord;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One authored CMS record (V9 §1).
 *
 * The payload mirrors `ContentRecord` in client/src/services/types.ts exactly --
 * including the OPTIONAL publishAt/unpublishAt keys. The editor distinguishes
 * "no window set" from "window set to null", and sending an explicit null would
 * make a subsequent save clear a schedule the operator never touched.
 *
 * `data` is projected unchanged: authored copy is authoritative, and a server
 * that "helpfully" reordered or defaulted fields would make the editor's
 * optimistic-concurrency check impossible.
 *
 * @mixin ContentRecord
 */
final class ContentResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ContentRecord $record */
        $record = $this->resource;

        $out = [
            'id' => $record->uuid,
            'kind' => $record->kind->value,
            'key' => $record->key,
            'status' => $record->status->value,
        ];

        if ($record->publish_at !== null) {
            $out['publishAt'] = $record->publish_at->toIso8601String();
        }

        if ($record->unpublish_at !== null) {
            $out['unpublishAt'] = $record->unpublish_at->toIso8601String();
        }

        $out['data'] = $record->data;
        $out['version'] = $record->version;
        $out['updatedAt'] = $record->updated_at?->toIso8601String() ?? '';
        $out['updatedBy'] = (string) ($record->updated_by ?? '');
        // `updated_by_id` is a real FK, so a seeded row has none: the contract's
        // sentinel is the actor label, which is exactly what 'system' means here.
        $out['updatedById'] = $record->updated_by_id !== null
            ? (string) $record->updated_by_id
            : (string) ($record->updated_by ?? '');
        $out['history'] = array_values($record->history ?? []);

        return $out;
    }

    /**
     * Row shape for the content hub list (`ContentListEntry`): identity, status
     * and version only. A hub never needs the document bodies.
     *
     * @return array<string, mixed>
     */
    public static function listEntry(ContentRecord $record): array
    {
        $out = [
            'id' => $record->uuid,
            'kind' => $record->kind->value,
            'key' => $record->key,
            'status' => $record->status->value,
            'version' => $record->version,
            'updatedAt' => $record->updated_at?->toIso8601String() ?? '',
            'updatedBy' => (string) ($record->updated_by ?? ''),
        ];

        if ($record->publish_at !== null) {
            $out['publishAt'] = $record->publish_at->toIso8601String();
        }

        if ($record->unpublish_at !== null) {
            $out['unpublishAt'] = $record->unpublish_at->toIso8601String();
        }

        return $out;
    }
}
