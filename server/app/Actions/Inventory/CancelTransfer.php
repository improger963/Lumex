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
 * Cancel a transfer before it ships (V4 §12).
 *
 * Only drafts and approved transfers are cancellable — once goods have
 * physically dispatched, correction goes through compensating movements, never
 * a backstate rewrite (§08). No ledger rows are written: nothing moved.
 */
final class CancelTransfer
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{transfer: InventoryTransfer} */
    public function handle(User $actor, InventoryTransfer $transfer, ?string $reason = null, ?int $expectedVersion = null): array
    {
        $result = $this->engine->run(function () use ($actor, $transfer, $reason, $expectedVersion) {
            /** @var InventoryTransfer $fresh */
            $fresh = InventoryTransfer::query()->whereKey($transfer->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if (! $fresh->status->canCancel()) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $fresh->forceFill([
                'status' => TransferStatus::Cancelled,
                'cancelled_by' => $actor->id,
                'cancelled_at' => now(),
                'cancellation_reason' => $reason,
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::TransferCancelled,
            'transfer.updated',
            'transfer',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => TransferStatus::Cancelled->value],
            changedFields: ['status'],
            auditMeta: ['reference_number' => $result->reference_number, 'reason' => $reason],
        );

        return ['transfer' => $result->load('items')];
    }
}
