<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\CountStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryCount;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use Illuminate\Http\Request;

/**
 * Abandon a count session (V4 §13).
 *
 * Reachable from any non-terminal state; nothing has been posted to the ledger
 * until approval, so cancellation writes no movements and leaves the full
 * count history intact.
 */
final class CancelInventoryCount
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{count: InventoryCount} */
    public function handle(User $actor, InventoryCount $count, ?string $reason = null, ?int $expectedVersion = null): array
    {
        $result = $this->engine->run(function () use ($actor, $count, $reason, $expectedVersion) {
            /** @var InventoryCount $fresh */
            $fresh = InventoryCount::query()->whereKey($count->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if ($fresh->status->isTerminal()) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $fresh->forceFill([
                'status' => CountStatus::Cancelled,
                'cancelled_by' => $actor->id,
                'cancelled_at' => now(),
                'notes' => trim(($fresh->notes ? $fresh->notes.' / ' : '').($reason ?? '')) ?: $fresh->notes,
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::CountCancelled,
            'count.updated',
            'count',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => CountStatus::Cancelled->value],
            changedFields: ['status'],
            auditMeta: ['reference_number' => $result->reference_number, 'reason' => $reason],
        );

        return ['count' => $result->load('items')];
    }
}
