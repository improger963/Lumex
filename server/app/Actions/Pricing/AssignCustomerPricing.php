<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CustomerPricingGroup;
use App\Exceptions\ApiException;
use App\Models\CustomerPricingAssignment;
use App\Models\PriceList;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Grant a customer a commercial classification (Backend V5 §08).
 *
 * Wholesale/VIP status is assigned by authorized staff only — nothing in the
 * customer-facing API can set it, and the pricing engine derives the group
 * from this table on every pass, so a client-claimed tier never exists (§03).
 * Exactly one active assignment per user is enforced here (MySQL has no
 * partial unique): a new grant atomically revokes the previous one, keeping
 * its row for history. An optional customer-specific price list (§07) must be
 * a CUSTOMER-type list; the group column and the list stay coherent because
 * both are validated in the same transaction.
 */
final class AssignCustomerPricing
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array{group: string, price_list_id?: int|null, expires_at?: mixed, notes?: string|null}  $input
     */
    public function handle(User $actor, User $customer, array $input): CustomerPricingAssignment
    {
        $group = CustomerPricingGroup::tryFrom((string) ($input['group'] ?? ''))
            ?? throw new ApiException(422, 'GROUP_INVALID', __('pricing.errors.GROUP_INVALID'));

        $listId = $input['price_list_id'] ?? null;

        if ($listId !== null) {
            $list = PriceList::query()->whereKey($listId)->first();

            if ($list === null || ! $list->is_active) {
                throw new ApiException(422, 'LIST_NOT_AVAILABLE', __('pricing.errors.LIST_NOT_AVAILABLE'));
            }

            if ($list->type->value !== 'customer') {
                throw new ApiException(422, 'LIST_TYPE_MISMATCH', __('pricing.errors.LIST_TYPE_MISMATCH'));
            }
        }

        $expiresAt = $input['expires_at'] ?? null;

        if ($expiresAt !== null && $expiresAt <= now()) {
            throw new ApiException(422, 'EXPIRES_INVALID', __('pricing.errors.EXPIRES_INVALID'));
        }

        $superseded = 0;

        $assignment = DB::transaction(function () use ($actor, $customer, $group, $listId, $expiresAt, $input, &$superseded): CustomerPricingAssignment {
            // One active assignment per user: the previous grant is revoked
            // (row kept) inside the same transaction (§08 conflict prevention).
            $previous = CustomerPricingAssignment::query()
                ->where('user_id', $customer->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->get();

            $superseded = $previous->count();

            foreach ($previous as $old) {
                $old->forceFill([
                    'is_active' => false,
                    'revoked_at' => now(),
                    'revoked_by' => $actor->id,
                    'revocation_reason' => 'superseded',
                ])->save();
            }

            return CustomerPricingAssignment::query()->create([
                'user_id' => $customer->id,
                'group' => $group,
                'price_list_id' => $listId,
                'is_active' => true,
                'assigned_at' => now(),
                'assigned_by' => $actor->id,
                'expires_at' => $expiresAt,
                'notes' => $input['notes'] ?? null,
                'version' => 1,
            ]);
        });

        $this->emit(
            $this->request,
            AuditEvent::PricingAssignmentUpdated,
            'customer_pricing.assigned',
            'customer_pricing_assignment',
            (string) $assignment->id,
            [(string) $customer->id],
            $actor,
            changedFields: ['group', 'price_list_id'],
            auditMeta: [
                'customer_id' => $customer->id,
                'group' => $group->value,
                'price_list_id' => $listId,
                'superseded' => $superseded,
            ],
        );

        // Sensitive eligibility change: audit row above; cache invalidation
        // lands with v5-cache (§08/§27/§34).

        return $assignment;
    }
}
