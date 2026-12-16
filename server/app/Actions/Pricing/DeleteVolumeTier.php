<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Models\PricingRevision;
use App\Models\User;
use App\Models\VolumePriceTier;
use Illuminate\Http\Request;

/**
 * Remove a volume tier (Backend V5 §11).
 *
 * Hard delete is safe here: tiers are pure ladder steps with no downstream
 * ledger — quotes snapshot the applied tier payload (§24), so history keeps
 * its own copy and never dangles on this row. Prices revert to the base
 * flow at the next engine read.
 */
final class DeleteVolumeTier
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    public function handle(User $actor, VolumePriceTier $tier, mixed $expectedVersion = null): void
    {
        $this->guardVersion((int) $tier->version, $expectedVersion);

        $tier->delete();

        PricingRevision::bump('global'); // ladder changed → quotes stale (§24)

        $this->emit(
            $this->request,
            AuditEvent::VolumeTierDeleted,
            'volume_tier.deleted',
            'volume_tier',
            (string) $tier->id,
            [(string) $tier->product_id],
            $actor,
            auditMeta: ['list_id' => $tier->price_list_id, 'min_qty' => (string) $tier->min_qty],
        );
    }
}
