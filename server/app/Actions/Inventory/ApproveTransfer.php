<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\TransferStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryTransfer;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use Illuminate\Http\Request;

/**
 * Approve a drafted transfer (V4 §12).
 *
 * Explicit lifecycle transition — approval is its own endpoint, never a
 * generic status mutation. Only drafts can be approved; the actor is stamped
 * and the optimistic-lock token is honored.
 */
final class ApproveTransfer
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{transfer: InventoryTransfer} */
    public function handle(User $actor, InventoryTransfer $transfer, ?int $expectedVersion = null): array
    {
        $result = $this->engine->run(function () use ($actor, $transfer, $expectedVersion) {
            /** @var InventoryTransfer $fresh */
            $fresh = InventoryTransfer::query()->whereKey($transfer->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status !== TransferStatus::Draft) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            if (! $fresh->items()->exists()) {
                throw new ApiException(422, 'TRANSFER_LINES_REQUIRED', __('inventory.errors.TRANSFER_LINES_REQUIRED'));
            }

            $fresh->forceFill([
                'status' => TransferStatus::Approved,
                'approved_by' => $actor->id,
                'approved_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::TransferApproved,
            'transfer.updated',
            'transfer',
            (string) $transfer->id,
            [],
            $actor,
            hint: ['status' => TransferStatus::Approved->value],
            changedFields: ['status'],
            auditMeta: ['reference_number' => $transfer->reference_number],
        );

        return ['transfer' => $result->load('items')];
    }
}
