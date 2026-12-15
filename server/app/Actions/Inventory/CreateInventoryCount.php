<?php

namespace App\Actions\Inventory;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Enums\AuditEvent;
use App\Enums\CountStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\InventoryCount;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Inventory\InventoryEngine;
use App\Services\Inventory\SellableItems;
use App\Support\DocumentNumbers;
use Illuminate\Http\Request;

/**
 * Open a physical count session (V4 §13).
 *
 * Expected quantities are snapshotted from the balances at creation — the
 * snapshot is what differences are measured against later, so concurrent
 * stock movement cannot silently rewrite the count baseline. Scope "full"
 * enumerates every balance row of the warehouse; scope "selected" counts the
 * supplied sellable list (expected 0 where no balance row exists yet).
 */
final class CreateInventoryCount
{
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly InventoryEngine $engine,
        private readonly SellableItems $sellables,
    ) {}

    /**
     * @param  array{warehouseId: int, scope?: string, name?: ?string, notes?: ?string, lines?: list<array{sellableType: string, sellableId: int|string}>}  $input
     * @return array{count: InventoryCount}
     */
    public function handle(User $actor, array $input): array
    {
        $scope = $input['scope'] ?? 'selected';
        if (! in_array($scope, ['full', 'selected'], true)) {
            throw new ApiException(422, 'INVALID_COUNT_SCOPE', __('inventory.errors.INVALID_COUNT_SCOPE'));
        }
        if ($scope === 'selected' && empty($input['lines'])) {
            throw new ApiException(422, 'COUNT_LINES_REQUIRED', __('inventory.errors.COUNT_LINES_REQUIRED'));
        }

        $count = $this->engine->run(function () use ($input, $scope) {
            $warehouse = Warehouse::query()->active()->findOrFail((int) $input['warehouseId']);

            $count = InventoryCount::query()->create([
                'reference_number' => DocumentNumbers::next('IC', 'inventory_counts'),
                'warehouse_id' => $warehouse->id,
                'scope' => $scope,
                'status' => CountStatus::Draft,
                'name' => $input['name'] ?? null,
                'notes' => $input['notes'] ?? null,
            ]);

            $specs = $scope === 'full'
                ? InventoryBalance::query()->where('warehouse_id', $warehouse->id)
                    ->get(['sellable_type', 'sellable_id', 'on_hand_qty'])
                    ->map(fn (InventoryBalance $b): array => [
                        'type' => (string) $b->sellable_type,
                        'id' => (int) $b->sellable_id,
                        'expected' => (string) $b->on_hand_qty,
                    ])->all()
                : array_map(function (array $line) use ($warehouse): array {
                    $balance = InventoryBalance::query()
                        ->forSellable((string) $line['sellableType'], (int) $line['sellableId'])
                        ->where('warehouse_id', $warehouse->id)
                        ->first();

                    return [
                        'type' => (string) $line['sellableType'],
                        'id' => (int) $line['sellableId'],
                        'expected' => (string) ($balance?->on_hand_qty ?? '0'),
                    ];
                }, $input['lines'] ?? []);

            foreach ($specs as $spec) {
                $sellable = $this->sellables->resolve($spec['type'], $spec['id']);

                $count->items()->create([
                    'sellable_type' => $sellable['type'],
                    'sellable_id' => $sellable['id'],
                    'product_id' => $sellable['product']->id,
                    'variant_id' => $sellable['variant']?->id,
                    'expected_qty' => $spec['expected'],
                ]);
            }

            return $count->load('items');
        });

        $this->emit(
            $this->request,
            AuditEvent::CountCreated,
            'count.updated',
            'count',
            (string) $count->id,
            $count->items->pluck('product_id')->map(fn ($id): string => (string) $id)->unique()->values()->all(),
            $actor,
            hint: ['status' => CountStatus::Draft->value],
            changedFields: ['status'],
            auditMeta: [
                'reference_number' => $count->reference_number,
                'warehouse_id' => $count->warehouse_id,
                'scope' => $count->scope,
                'lines' => $count->items->count(),
            ],
        );

        return ['count' => $count];
    }
}
