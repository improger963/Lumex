<?php

namespace App\Http\Resources;

use App\Models\OrderStatusHistory;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Append-only order timeline entry (Backend V6 §21/§33). Each row records WHICH
 * state dimension moved — lifecycle status is only one of four independent
 * dimensions (§22). Internal entries (staff notes, system reconciliation) never
 * render in the customer projection; the filter is applied here as well as in
 * the query so a leaked relation can't bypass it.
 *
 * @mixin OrderStatusHistory
 */
final class OrderStatusHistoryResource extends JsonResource
{
    public function __construct(OrderStatusHistory $entry, private readonly bool $admin = false)
    {
        parent::__construct($entry);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var OrderStatusHistory $h */
        $h = $this->resource;

        $out = [
            'id' => (string) $h->id,
            'kind' => $h->kind,
            'dimension' => $h->dimension,
            'from' => $h->from_state,
            'to' => $h->to_state,
            'reasonCode' => $h->reason_code,
            'note' => $h->note,
            'actorRole' => $h->actor_role,
            'createdAt' => $h->created_at?->toIso8601String(),
        ];

        if ($this->admin) {
            $out['internal'] = (bool) $h->internal;
            $out['requestId'] = $h->request_id;
            $out['metadata'] = $h->metadata;
        }

        return $out;
    }
}
