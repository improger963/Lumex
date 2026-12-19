<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Promotion;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Promotion projection for the unified Admin surface (Backend V5 §12–§17 / §29 / §37).
 *
 * Renders the full rule set the admin editor needs — targets, conditions,
 * benefits and localized copy — alongside BOTH the stored operator status and
 * the window-derived effective status (§17), so the UI can show "Scheduled" /
 * "Expired" truthfully without recomputing window math client-side. Daily
 * offers ride the same shape with `isDailyOffer=true` (§20). internal_notes and
 * actor ids are model-hidden and never reach here on non-admin renders.
 *
 * @mixin Promotion
 */
final class PromotionResource extends JsonResource
{
    use FormatsMoney;

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Promotion $p */
        $p = $this->resource;

        $admin = $request->user()?->canPermission('discounts') ?? false;

        return [
            'id' => (string) $p->id,
            'reference' => $p->reference,
            'status' => $p->status?->value,
            'statusLabel' => $p->status?->label(),
            'effectiveStatus' => $p->effectiveStatus()->value,
            'priority' => $p->priority,
            'isExclusive' => (bool) $p->is_exclusive,
            'isDailyOffer' => (bool) $p->is_daily_offer,
            'displayPriority' => $p->display_priority,
            'mediaRef' => $p->media_ref,
            'startsAt' => $p->starts_at?->toIso8601String(),
            'endsAt' => $p->ends_at?->toIso8601String(),
            'usageLimit' => $p->usage_limit,
            'perCustomerLimit' => $p->per_customer_limit,
            'usedCount' => (int) $p->used_count,
            'title' => $p->localized('title'),
            'description' => $p->localized('description'),
            'targets' => $p->relationLoaded('targets')
                ? $p->targets->map(fn ($t) => [
                    'type' => $t->target_type?->value,
                    'id' => $t->target_id !== null ? (string) $t->target_id : null,
                    'value' => $t->target_key,
                    'exclude' => (bool) $t->is_exclusion,
                ])->values()->all()
                : null,
            'conditions' => $p->relationLoaded('conditions')
                ? $p->conditions->map(fn ($c) => [
                    'type' => $c->type?->value,
                    'operand' => $c->operand(),
                ])->values()->all()
                : null,
            'benefits' => $p->relationLoaded('benefits')
                ? $p->benefits->map(fn ($b) => [
                    'type' => $b->type?->value,
                    'percent' => $b->percent,
                    'amount' => $this->major($b->amount_minor),
                    'salePrice' => $this->major($b->sale_price_minor),
                    'cap' => $this->major($b->cap_minor),
                    'currency' => $b->currency,
                ])->values()->all()
                : null,
            'version' => (int) $p->version,
            'internalNotes' => $admin ? $p->internal_notes : null,
            'createdAt' => $p->created_at?->toIso8601String(),
            'updatedAt' => $p->updated_at?->toIso8601String(),
        ];
    }
}
