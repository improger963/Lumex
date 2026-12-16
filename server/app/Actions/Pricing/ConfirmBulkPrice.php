<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PriceBulkOperationStatus;
use App\Enums\PriceHistorySource;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceBulkOperation;
use App\Models\PriceBulkOperationItem;
use App\Models\PriceHistory;
use App\Models\PriceListItem;
use App\Models\PricingRevision;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Bulk price CONFIRM (Backend V5 §30).
 *
 * Applies exactly the previewed item set — never a recompute. Each row's live
 * price is re-read under lock; anything that moved since preview is Skipped with
 * a reason, so a concurrent edit is never silently clobbered (§33). Base-price
 * rows reuse RecordBasePrice (source Bulk) so there is one audited write path;
 * price-list rows update their list item and journal the same way. The operation
 * locks to a terminal Completed state and replays are idempotent.
 */
final class ConfirmBulkPrice
{
    use RecordsPricingMutation;

    public function __construct(
        private readonly Request $request,
        private readonly RecordBasePrice $basePrice,
    ) {}

    /**
     * @param  array{idempotency_key?: string|null, reason?: string|null}  $input
     * @return array<string, mixed>
     */
    public function handle(User $actor, PriceBulkOperation $operation, array $input = []): array
    {
        $reason = $input['reason'] ?? 'bulk: '.$operation->reference;

        $result = DB::transaction(function () use ($actor, $operation, $reason): array {
            /** @var PriceBulkOperation $fresh */
            $fresh = PriceBulkOperation::query()
                ->whereKey($operation->id)
                ->lockForUpdate()
                ->firstOrFail();

            // Replay: a finished operation returns its stored outcome (§33).
            if ($fresh->status !== PriceBulkOperationStatus::Previewed) {
                return ['replayed' => true, 'operation' => $fresh];
            }

            $isList = $fresh->price_list_id !== null;
            $applied = 0;
            $skipped = 0;
            $failed = 0;

            $items = PriceBulkOperationItem::query()
                ->where('price_bulk_operation_id', $fresh->id)
                ->where('status', 'previewed')
                ->orderBy('id')
                ->get();

            foreach ($items as $item) {
                $live = $isList
                    ? $this->liveListPrice($fresh->price_list_id, $item)
                    : $this->liveBasePrice($item->sellable_type, $item->sellable_id);

                if ($live !== $item->previous_unit_price_minor) {
                    $item->forceFill(['status' => 'skipped', 'skip_reason' => 'price_changed_after_preview'])->save();
                    $skipped++;

                    continue;
                }

                try {
                    $isList
                        ? $this->applyList($actor, $fresh, $item, $reason)
                        : $this->applyBase($actor, $item, $reason);

                    $item->forceFill(['status' => 'applied'])->save();
                    $applied++;
                } catch (ApiException) {
                    $item->forceFill(['status' => 'failed', 'skip_reason' => 'apply_rejected'])->save();
                    $failed++;
                }
            }

            $fresh->forceFill([
                'status' => PriceBulkOperationStatus::Completed,
                'applied_count' => $applied,
                'skipped_count' => $skipped,
                'failed_count' => $failed,
                'confirmed_at' => now(),
                'finished_at' => now(),
                'idempotency_key' => $input['idempotency_key'] ?? null,
            ])->save();

            if ($applied > 0) {
                PricingRevision::bump('global');
            }

            return ['replayed' => false, 'operation' => $fresh];
        });

        $fresh = $result['operation'];

        if (! $result['replayed']) {
            $this->emit(
                $this->request,
                AuditEvent::BulkPriceConfirmed,
                'bulk_price.confirmed',
                'price_bulk_operation',
                (string) $fresh->id,
                [],
                $actor,
                changedFields: ['prices'],
                auditMeta: [
                    'applied' => $fresh->applied_count,
                    'skipped' => $fresh->skipped_count,
                    'failed' => $fresh->failed_count,
                ],
                invalidates: ['prices', 'quotes', 'catalog'],
            );
        }

        return ['operation' => $fresh, 'replayed' => (bool) $result['replayed']];
    }

    private function liveBasePrice(string $type, int $id): ?int
    {
        if ($type === InventoryBalance::SELLABLE_VARIANT) {
            $variant = ProductVariant::query()->whereKey($id)->first();

            return $variant?->price_delta_minor === null ? null : (int) $variant->price_delta_minor;
        }

        $product = Product::query()->whereKey($id)->first();

        return $product?->base_price_minor === null ? null : (int) $product->base_price_minor;
    }

    private function liveListPrice(?int $listId, PriceBulkOperationItem $item): ?int
    {
        $row = PriceListItem::query()
            ->where('price_list_id', $listId)
            ->where('sellable_type', $item->sellable_type)
            ->where('sellable_id', $item->sellable_id)
            ->first();

        return $row === null ? null : (int) $row->unit_price_minor;
    }

    /** Base-price apply reuses the single-edit writer, so history + event match (§25). */
    private function applyBase(User $actor, PriceBulkOperationItem $item, string $reason): void
    {
        $this->basePrice->handle($actor, $item->sellable_type, (int) $item->sellable_id, [
            'price_minor' => (int) $item->proposed_unit_price_minor,
            'reason' => $reason,
            'source' => PriceHistorySource::Bulk,
        ]);
    }

    private function applyList(User $actor, PriceBulkOperation $operation, PriceBulkOperationItem $item, string $reason): void
    {
        $row = PriceListItem::query()
            ->where('price_list_id', $operation->price_list_id)
            ->where('sellable_type', $item->sellable_type)
            ->where('sellable_id', $item->sellable_id)
            ->firstOrFail();

        $row->forceFill(['unit_price_minor' => (int) $item->proposed_unit_price_minor])->save();

        PriceHistory::query()->create([
            'sellable_type' => $item->sellable_type,
            'sellable_id' => $item->sellable_id,
            'product_id' => (int) $row->product_id,
            'variant_id' => $row->variant_id === null ? null : (int) $row->variant_id,
            'price_list_id' => $operation->price_list_id,
            'currency' => $operation->currency,
            'previous_unit_price_minor' => $item->previous_unit_price_minor,
            'new_unit_price_minor' => (int) $item->proposed_unit_price_minor,
            'source' => PriceHistorySource::Bulk,
            'reason' => $reason,
            'effective_at' => now(),
            'actor_id' => $actor->id,
            'request_id' => (string) $this->request->attributes->get('lumex_request_id'),
        ]);
    }
}
