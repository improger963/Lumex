<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Domain\Money;
use App\Enums\AuditEvent;
use App\Enums\PriceBulkOperationMode;
use App\Enums\PriceBulkOperationStatus;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceBulkOperation;
use App\Models\PriceBulkOperationItem;
use App\Models\PriceList;
use App\Models\PriceListItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Bulk price PREVIEW (Backend V5 §30).
 *
 * Resolves the targeted sellables for a scope, computes each proposed unit price
 * with exact integer money + the round-to-10-AMD lattice (§05), and persists the
 * operation + its per-item previous → proposed rows in a `previewed` state. Nothing
 * is written to live prices here — confirmation applies exactly this frozen set.
 * A sellable whose relative adjustment has no base to work from is left out and
 * reported, never invented (§06).
 */
final class PreviewBulkPrice
{
    use RecordsPricingMutation;

    private const SCOPES = ['sellables', 'category', 'brand', 'price_list'];

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function handle(User $actor, array $input): array
    {
        $mode = PriceBulkOperationMode::tryFrom((string) ($input['mode'] ?? ''))
            ?? throw new ApiException(422, 'MODE_INVALID', __('pricing.errors.MODE_INVALID'));

        $scopeType = (string) ($input['scope_type'] ?? '');

        if (! in_array($scopeType, self::SCOPES, true)) {
            throw new ApiException(422, 'SCOPE_INVALID', __('pricing.errors.SCOPE_INVALID'));
        }

        $priceListId = isset($input['price_list_id']) ? (int) $input['price_list_id'] : null;

        if ($scopeType === 'price_list') {
            $priceListId = $input['scope_id'] !== null ? (int) $input['scope_id'] : $priceListId;

            if ($priceListId === null || PriceList::query()->whereKey($priceListId)->doesntExist()) {
                throw new ApiException(422, 'LIST_NOT_AVAILABLE', __('pricing.errors.LIST_NOT_AVAILABLE'));
            }
        }

        $operand = $input['operand_value'] ?? null;

        if ($this->modeNeedsOperand($mode) && ($operand === null || (float) $operand === 0.0)) {
            throw new ApiException(422, 'OPERAND_INVALID', __('pricing.errors.OPERAND_INVALID'));
        }

        [$pairs, $listItems] = $this->resolveScope($scopeType, $input, $priceListId);

        $step = (int) config('lumex.pricing.lattice_step_minor', Money::PRICE_LATTICE_MINOR);

        return DB::transaction(function () use ($actor, $mode, $scopeType, $input, $operand, $priceListId, $pairs, $listItems, $step): array {
            $operation = PriceBulkOperation::query()->create([
                'reference' => DocumentNumbers::next('BP', 'price_bulk_operations', 'reference'),
                'mode' => $mode->value,
                'scope_type' => $scopeType,
                'scope_id' => $input['scope_id'] ?? null,
                'price_list_id' => $priceListId,
                'operand_value' => $operand,
                'currency' => config('lumex.pricing.currency', 'AMD'),
                'status' => PriceBulkOperationStatus::Previewed->value,
                'notes' => $input['notes'] ?? null,
                'created_by' => $actor->id,
                'previewed_at' => now(),
                'summary' => ['unpriceable' => 0, 'total_targets' => count($pairs) + count($listItems)],
            ]);

            $previewed = 0;
            $unpriceable = 0;

            // Base-price scope: previous value comes from the stored product/variant price.
            foreach ($pairs as [$type, $id, $current]) {
                $proposed = $this->compute($mode, $operand, $current, $step);

                if ($proposed === null) {
                    $unpriceable++;

                    continue;
                }

                PriceBulkOperationItem::query()->create([
                    'price_bulk_operation_id' => $operation->id,
                    'sellable_type' => $type,
                    'sellable_id' => $id,
                    'previous_unit_price_minor' => $current,
                    'proposed_unit_price_minor' => $proposed,
                    'status' => 'previewed',
                ]);
                $previewed++;
            }

            // Price-list scope: previous value is the list item's unit price (§07).
            foreach ($listItems as $item) {
                $proposed = $this->compute($mode, $operand, (int) $item->unit_price_minor, $step);

                if ($proposed === null) {
                    $unpriceable++;

                    continue;
                }

                PriceBulkOperationItem::query()->create([
                    'price_bulk_operation_id' => $operation->id,
                    'sellable_type' => $item->sellable_type,
                    'sellable_id' => $item->sellable_id,
                    'previous_unit_price_minor' => (int) $item->unit_price_minor,
                    'proposed_unit_price_minor' => $proposed,
                    'status' => 'previewed',
                ]);
                $previewed++;
            }

            $operation->forceFill([
                'preview_count' => $previewed,
                'summary' => ['unpriceable' => $unpriceable, 'total_targets' => count($pairs) + count($listItems)],
            ])->save();

            $this->emit(
                $this->request,
                AuditEvent::BulkPricePreviewed,
                'bulk_price.previewed',
                'price_bulk_operation',
                (string) $operation->id,
                [],
                $actor,
                auditMeta: ['mode' => $mode->value, 'scope' => $scopeType, 'preview_count' => $previewed],
            );

            return ['operation' => $operation->loadCount('items')];
        });
    }

    private function modeNeedsOperand(PriceBulkOperationMode $mode): bool
    {
        return in_array($mode, [
            PriceBulkOperationMode::SetPrice,
            PriceBulkOperationMode::PercentAdjust,
            PriceBulkOperationMode::FixedAdjust,
        ], true);
    }

    /**
     * @return array{0: list<array{0: string, 1: int, 2: int|null}>, 1: list<PriceListItem>}
     */
    private function resolveScope(string $scopeType, array $input, ?int $priceListId): array
    {
        if ($scopeType === 'price_list') {
            $items = PriceListItem::query()
                ->where('price_list_id', $priceListId)
                ->whereNull('valid_to')
                ->get()
                ->all();

            return [[], $items];
        }

        $pairs = [];

        if ($scopeType === 'sellables') {
            foreach ((array) ($input['sellables'] ?? []) as $sel) {
                $type = (string) ($sel['type'] ?? '');
                $id = (int) ($sel['id'] ?? 0);

                if (! in_array($type, [InventoryBalance::SELLABLE_PRODUCT, InventoryBalance::SELLABLE_VARIANT], true) || $id <= 0) {
                    throw new ApiException(422, 'SELLABLE_INVALID', __('pricing.errors.SELLABLE_INVALID'));
                }

                $pairs[] = [$type, $id, $this->currentBase($type, $id)];
            }

            return [$pairs, []];
        }

        // category | brand → published products under the node.
        $column = $scopeType === 'category' ? 'category_id' : 'brand_id';
        $scopeId = (int) ($input['scope_id'] ?? 0);

        if ($scopeId <= 0) {
            throw new ApiException(422, 'SCOPE_INVALID', __('pricing.errors.SCOPE_INVALID'));
        }

        Product::query()
            ->where($column, $scopeId)
            ->whereNotNull('base_price_minor')
            ->get(['id', 'base_price_minor'])
            ->each(function (Product $p) use (&$pairs): void {
                $pairs[] = [InventoryBalance::SELLABLE_PRODUCT, (int) $p->id, (int) $p->base_price_minor];
            });

        return [$pairs, []];
    }

    private function currentBase(string $type, int $id): ?int
    {
        if ($type === InventoryBalance::SELLABLE_VARIANT) {
            $variant = ProductVariant::query()->whereKey($id)->first();

            return $variant === null ? null : ($variant->price_delta_minor === null ? null : (int) $variant->price_delta_minor);
        }

        $product = Product::query()->whereKey($id)->first();

        return $product === null || $product->base_price_minor === null ? null : (int) $product->base_price_minor;
    }

    /** Exact integer money; lattice-rounded. Null when a relative op has no base. */
    private function compute(PriceBulkOperationMode $mode, mixed $operand, ?int $current, int $step): ?int
    {
        $money = static fn (int $minor): int => Money::fromMinorUnits($minor)->onLattice('nearest', $step)->minorUnits;

        switch ($mode) {
            case PriceBulkOperationMode::SetPrice:
                $target = $this->toMinor($operand);

                return $target !== null && $target > 0 ? $money($target) : null;

            case PriceBulkOperationMode::RoundUp:
            case PriceBulkOperationMode::RoundDown:
                if ($current === null) {
                    return null;
                }
                $lattice = $mode === PriceBulkOperationMode::RoundUp ? 'up' : 'down';

                return max(1, Money::fromMinorUnits($current)->onLattice($lattice, $step)->minorUnits);

            case PriceBulkOperationMode::PercentAdjust:
            case PriceBulkOperationMode::FixedAdjust:
                if ($current === null || $current <= 0) {
                    return null;
                }

                $base = Money::fromMinorUnits($current);

                if ($mode === PriceBulkOperationMode::PercentAdjust) {
                    $bps = (int) round(((float) $operand) * 100);
                    $deltaMinor = abs($base->percentOf(abs($bps))->minorUnits);
                    $result = $bps >= 0 ? $current + $deltaMinor : $current - $deltaMinor;
                } else {
                    $amount = $this->toMinor(abs((float) $operand));
                    $amount ??= 0;
                    $result = ((float) $operand) >= 0 ? $current + $amount : $current - $amount;
                }

                return $result > 0 ? $money($result) : null;
        }

        return null;
    }
}
