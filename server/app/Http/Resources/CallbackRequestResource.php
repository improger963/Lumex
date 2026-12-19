<?php

namespace App\Http\Resources;

use App\Models\CallbackRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin CallbackRequest
 */
class CallbackRequestResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;

        return [
            'id' => (string) $row->id,
            'name' => $row->name,
            'phone' => $row->phone,
            'topic' => $row->topic,
            'message' => $row->message,
            'userId' => $row->user_id !== null ? (string) $row->user_id : null,
            'status' => $row->status,
            'handledAt' => optional($row->handled_at)->toIso8601String(),
            'createdAt' => optional($row->created_at)->toIso8601String(),
            // The queue prints a name, not an id: resolved from the staff account and
            // only when the relation was loaded, because a bare projection must not
            // lazy-read (Model::shouldBeStrict).
            'handledBy' => $row->relationLoaded('handler')
                ? ($row->handler?->name ?? null)
                : null,
        ];
    }
}
