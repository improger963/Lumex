<?php

namespace App\Http\Resources;

use App\Models\CustomerFollowup;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin CustomerFollowup
 */
class CustomerFollowupResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $row = $this->resource;

        return [
            'id' => $row->id,
            'uuid' => $row->uuid,
            'user_id' => $row->user_id,
            'assigned_to' => $row->assigned_to,
            'kind' => $row->kind,
            'subject' => $row->subject,
            'notes' => $row->notes,
            'due_at' => optional($row->due_at)->toIso8601String(),
            'status' => $row->status,
            'priority' => (int) $row->priority,
            'completed_at' => optional($row->completed_at)->toIso8601String(),
            'is_overdue' => $row->isOverdue(),
            'created_at' => optional($row->created_at)->toIso8601String(),
            // Only present when the controller eager-loaded the relations — the
            // queue needs a readable customer/assignee, and an unloaded relation
            // must not trigger a lazy read (N+1) inside a projection.
            'customer_name' => $row->relationLoaded('customer') && $row->customer
                ? ($row->customer->name ?? null)
                : null,
            'assignee_name' => $row->relationLoaded('assignee') && $row->assignee
                ? ($row->assignee->name ?? null)
                : null,
        ];
    }
}
