<?php

namespace App\Http\Resources;

use App\Models\CustomerNote;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin CustomerNote
 */
class CustomerNoteResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;

        return [
            'id' => $row->id,
            'uuid' => $row->uuid,
            'user_id' => $row->user_id,
            'author_id' => $row->author_id,
            'author_name' => $row->relationLoaded('author') && $row->author
                ? ($row->author->name ?? null)
                : null,
            'kind' => $row->kind,
            'body' => $row->body,
            'is_pinned' => (bool) $row->is_pinned,
            'pinned_at' => optional($row->pinned_at)->toIso8601String(),
            'created_at' => optional($row->created_at)->toIso8601String(),
        ];
    }
}
