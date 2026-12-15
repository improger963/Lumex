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
 * Submit a finished count for approval (V4 §13).
 *
 * Explicit transition in_progress → pending_approval; at least one line must
 * carry a counted quantity, and uncounted lines are simply excluded from the
 * later approval — a partial count never fabricates a zero on an uncounted SKU.
 */
final class SubmitInventoryCount
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
    ) {}

    /** @return array{count: InventoryCount} */
    public function handle(User $actor, InventoryCount $count, ?int $expectedVersion = null): array
    {
        $result = $this->engine->run(function () use ($actor, $count, $expectedVersion) {
            /** @var InventoryCount $fresh */
            $fresh = InventoryCount::query()->whereKey($count->id)->lockForUpdate()->firstOrFail();
            $this->guardVersion((int) $fresh->version, $expectedVersion);

            if (! in_array($fresh->status, [CountStatus::Draft, CountStatus::InProgress], true)) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            if (! $fresh->items()->whereNotNull('counted_qty')->exists()) {
                throw new ApiException(422, 'COUNT_LINES_REQUIRED', __('inventory.errors.COUNT_LINES_REQUIRED'));
            }

            $fresh->forceFill([
                'status' => CountStatus::PendingApproval,
                'submitted_to' => $actor->id,
                'submitted_at' => now(),
            ])->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::CountSubmitted,
            'count.updated',
            'count',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => CountStatus::PendingApproval->value],
            changedFields: ['status'],
            auditMeta: ['reference_number' => $result->reference_number],
        );

        return ['count' => $result->load('items')];
    }
}
