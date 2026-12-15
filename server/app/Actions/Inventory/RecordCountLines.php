<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\CountStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryCount;
use App\Models\User;
use App\Services\Inventory\InventoryEngine;
use App\Support\Qty;
use Illuminate\Http\Request;

/**
 * Record physically counted quantities (V4 §13).
 *
 * Lines may be re-counted until submission — the latest entry wins and the
 * difference is always recomputed against the frozen expected snapshot.
 * Counting never touches balances: discrepancies only become movements when
 * the session is approved (ApproveInventoryCount routes them through the
 * adjustment engine).
 */
final class RecordCountLines
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
    ) {}

    /**
     * @param  list<array{sellableType: string, sellableId: int|string, countedQty: string|int|float, note?: ?string}>  $lines
     * @return array{count: InventoryCount, updated: int}
     */
    public function handle(User $actor, InventoryCount $count, array $lines): array
    {
        if ($lines === []) {
            throw new ApiException(422, 'COUNT_LINES_REQUIRED', __('inventory.errors.COUNT_LINES_REQUIRED'));
        }

        $result = $this->engine->run(function () use ($actor, $count, $lines) {
            /** @var InventoryCount $fresh */
            $fresh = InventoryCount::query()->whereKey($count->id)->lockForUpdate()->firstOrFail();

            if (! $fresh->status->acceptsCountLines()) {
                throw new ApiException(409, 'TRANSITION_NOT_ALLOWED', __('inventory.errors.TRANSITION_NOT_ALLOWED'));
            }

            $updated = 0;
            foreach ($lines as $line) {
                $item = $fresh->items()
                    ->where('sellable_type', (string) $line['sellableType'])
                    ->where('sellable_id', (int) $line['sellableId'])
                    ->first();

                if ($item === null) {
                    throw new ApiException(422, 'COUNT_LINE_UNKNOWN', __('inventory.errors.COUNT_LINE_UNKNOWN'));
                }

                $counted = Qty::of($line['countedQty']);
                if (Qty::isNegative($counted)) {
                    throw new ApiException(422, 'NEGATIVE_QUANTITY', __('inventory.errors.NEGATIVE_QUANTITY'));
                }

                $item->forceFill([
                    'counted_qty' => $counted,
                    'difference_qty' => Qty::sub($counted, (string) $item->expected_qty),
                    'note' => $line['note'] ?? $item->note,
                ])->save();
                $updated++;
            }

            $fresh->forceFill([
                'status' => CountStatus::InProgress,
                'counted_by' => $actor->id,
                'started_at' => $fresh->started_at ?? now(),
            ])->save();
            $this->bumpVersion($fresh);

            return ['count' => $fresh, 'updated' => $updated];
        });

        $count = $result['count'];
        $productIds = $count->items()->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all();

        $this->emit(
            $this->request,
            AuditEvent::CountUpdated,
            'count.updated',
            'count',
            (string) $count->id,
            $productIds,
            $actor,
            hint: ['status' => $count->status->value],
            changedFields: ['counted'],
            auditMeta: ['reference_number' => $count->reference_number, 'lines' => $result['updated']],
        );

        return ['count' => $count->load('items'), 'updated' => $result['updated']];
    }
}
