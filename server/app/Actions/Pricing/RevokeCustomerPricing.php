<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\CustomerPricingAssignment;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Withdraw a customer's commercial classification (Backend V5 §08).
 *
 * Revocation flips the row — it is never deleted, so quotes and history
 * stay explainable after the fact. Once flipped, the pricing engine's live
 * lookup stops matching on its own; no cache or counter cleanup is needed
 * for correctness (v5-cache invalidates the derived reads).
 */
final class RevokeCustomerPricing
{
    use RecordsPricingMutation;

    private const REASONS = ['wholesale_ended', 'vip_ended', 'corrected', 'other'];

    public function __construct(private readonly Request $request) {}

    public function handle(
        User $actor,
        CustomerPricingAssignment $assignment,
        string $reason = 'other',
        ?string $note = null,
    ): CustomerPricingAssignment {
        if (! in_array($reason, self::REASONS, true)) {
            throw new ApiException(422, 'REASON_INVALID', __('pricing.errors.REASON_INVALID'));
        }

        $customer = $assignment->user()->value('id');

        DB::transaction(function () use ($actor, $assignment, $reason, $note): void {
            $fresh = CustomerPricingAssignment::query()
                ->whereKey($assignment->id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! $fresh->is_active) {
                throw new ApiException(422, 'ALREADY_REVOKED', __('pricing.errors.ALREADY_REVOKED'));
            }

            $fresh->forceFill([
                'is_active' => false,
                'revoked_at' => now(),
                'revoked_by' => $actor->id,
                'revocation_reason' => $reason.($note !== null ? ": {$note}" : ''),
            ])->save();

            $this->bumpVersion($fresh);
        });

        $assignment->refresh();

        $this->emit(
            $this->request,
            AuditEvent::PricingAssignmentRevoked,
            'customer_pricing.revoked',
            'customer_pricing_assignment',
            (string) $assignment->id,
            $customer === null ? [] : [(string) $customer],
            $actor,
            changedFields: ['is_active'],
            auditMeta: ['reason' => $reason],
        );

        return $assignment;
    }
}
