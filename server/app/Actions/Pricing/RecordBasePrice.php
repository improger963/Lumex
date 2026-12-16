<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PriceHistorySource;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceHistory;
use App\Models\PricingRevision;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Set a stored base price with mandatory provenance (Backend V5 §06 / §25).
 *
 * The base price is the fall-through of the whole pricing stack, so this is
 * the only path that changes it (bulk/import reuse it) and every real change
 * appends a price_history row — previous price, new price, actor, reason,
 * request id — inside the same transaction, then bumps the global pricing
 * revision so cached quotes report staleness (§24). A no-op price returns
 * unchanged without writing anything; history rows are never rewritten.
 */
final class RecordBasePrice
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array{price?: string|int|float, price_minor?: int, reason?: string|null, effective_at?: mixed, source?: PriceHistorySource}  $input
     * @return array{changed: bool, previous_minor: int|null, new_minor: int}
     */
    public function handle(User $actor, string $sellableType, int $sellableId, array $input): array
    {
        if (! in_array($sellableType, [InventoryBalance::SELLABLE_PRODUCT, InventoryBalance::SELLABLE_VARIANT], true)) {
            throw new ApiException(422, 'SELLABLE_INVALID', __('pricing.errors.SELLABLE_INVALID'));
        }

        // Bulk/import callers pass an exact minor value; the single-edit wire
        // supplies a major amount through MoneyParser (the only float edge).
        $minor = isset($input['price_minor'])
            ? (int) $input['price_minor']
            : $this->toMinor($input['price'] ?? null);

        if ($minor === null || $minor <= 0) {
            // §06: a base price is recorded, never invented or zeroed out.
            throw new ApiException(422, 'PRICE_INVALID', __('pricing.errors.PRICE_INVALID'));
        }

        if ($sellableType === InventoryBalance::SELLABLE_PRODUCT) {
            /** @var Product $entity */
            $entity = Product::query()->whereKey($sellableId)->firstOrFail();
            $previous = $entity->base_price_minor === null ? null : (int) $entity->base_price_minor;
        } else {
            /** @var ProductVariant $entity */
            $entity = ProductVariant::query()->whereKey($sellableId)->firstOrFail();
            $previous = $entity->price_delta_minor === null ? 0 : (int) $entity->price_delta_minor;
        }

        if ($previous === $minor) {
            return ['changed' => false, 'previous_minor' => $previous, 'new_minor' => $minor];
        }

        $requestId = (string) $this->request->attributes->get('lumex_request_id');
        $productId = $sellableType === InventoryBalance::SELLABLE_PRODUCT
            ? (int) $entity->id
            : (int) $entity->product_id;

        DB::transaction(function () use ($actor, $entity, $sellableType, $sellableId, $productId, $previous, $minor, $input, $requestId): void {
            if ($sellableType === InventoryBalance::SELLABLE_PRODUCT) {
                $entity->forceFill(['base_price_minor' => $minor])->save();
            } else {
                $entity->forceFill(['price_delta_minor' => $minor])->save();
            }

            PriceHistory::query()->create([
                'sellable_type' => $sellableType,
                'sellable_id' => $sellableId,
                'product_id' => $productId,
                'variant_id' => $sellableType === InventoryBalance::SELLABLE_VARIANT ? $sellableId : null,
                'price_list_id' => null,
                'currency' => config('lumex.pricing.currency', 'AMD'),
                'previous_unit_price_minor' => $previous,
                'new_unit_price_minor' => $minor,
                'source' => $input['source'] ?? PriceHistorySource::Manual,
                'reason' => $input['reason'] ?? null,
                'effective_at' => $input['effective_at'] ?? now(),
                'actor_id' => $actor->id,
                'request_id' => $requestId,
            ]);

            PricingRevision::bump('global');
        });

        $this->emit(
            $this->request,
            AuditEvent::BasePriceUpdated,
            'base_price.updated',
            'sellable',
            $sellableType.':'.$sellableId,
            [(string) $productId],
            $actor,
            changedFields: ['price'],
            auditMeta: ['previous_minor' => $previous, 'new_minor' => $minor, 'reason' => $input['reason'] ?? null],
        );

        return ['changed' => true, 'previous_minor' => $previous, 'new_minor' => $minor];
    }
}
