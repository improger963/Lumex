<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\CustomerPricingGroup;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceList;
use App\Models\PricingRevision;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Models\VolumePriceTier;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create or update a volume price tier (Backend V5 §11).
 *
 * Exact decimal comparisons through App\Support\Qty — quantities are
 * decimal(14,3) strings, never floats. A tier carries exactly one benefit
 * (percent reduction XOR fixed unit price) and overlaps are refused at write
 * time inside the same scope group (list + sellable + customer group): the
 * engine may pick deterministically, but administrators still never face an
 * ambiguous ladder. Semantics stay whole-line (Run D contract): the tier is
 * a step of the ladder, never a graduated per-unit schedule (§11 preserves
 * the distinction rather than inventing one).
 */
final class UpsertVolumeTier
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{tier: VolumePriceTier, created: bool}
     */
    public function handle(User $actor, array $input, ?VolumePriceTier $tier = null): array
    {
        $created = $tier === null;

        if ($tier !== null) {
            $this->guardVersion((int) $tier->version, $input['expected_version'] ?? null);
        }

        $list = PriceList::query()->whereKey($input['price_list_id'] ?? 0)->first();

        if ($list === null) {
            throw new ApiException(422, 'LIST_NOT_AVAILABLE', __('pricing.errors.LIST_NOT_AVAILABLE'));
        }

        $minQty = Qty::of($input['min_qty'] ?? '0');
        $maxQty = isset($input['max_qty']) && $input['max_qty'] !== null ? Qty::of($input['max_qty']) : null;

        if (! Qty::isPositive($minQty)) {
            throw new ApiException(422, 'QTY_INVALID', __('pricing.errors.QTY_INVALID'));
        }

        if ($maxQty !== null && Qty::cmp($maxQty, $minQty) <= 0) {
            throw new ApiException(422, 'QTY_RANGE_INVALID', __('pricing.errors.QTY_RANGE_INVALID'));
        }

        // Explicit null clears a benefit; an absent key keeps the stored one.
        $percentInput = array_key_exists('percent', $input) ? $input['percent'] : $tier?->percent;
        $unitInput = array_key_exists('unit_price', $input) ? $input['unit_price'] : $tier?->unit_price_minor;

        $hasPercent = $percentInput !== null;
        $hasFixed = $unitInput !== null;

        if ($hasPercent === $hasFixed) {
            throw new ApiException(422, 'BENEFIT_EXCLUSIVE', __('pricing.errors.BENEFIT_EXCLUSIVE'));
        }

        $percent = null;
        $unitMinor = null;

        if ($hasPercent) {
            $percent = (int) $percentInput;
            if ($percent < 1 || $percent > 99) {
                throw new ApiException(422, 'PERCENT_INVALID', __('pricing.errors.PERCENT_INVALID'));
            }
        } else {
            // Incoming values are major AMD units; stored ones are already minor.
            $unitMinor = array_key_exists('unit_price', $input)
                ? $this->toMinor($input['unit_price'])
                : (int) $unitInput;
            if ($unitMinor === null || $unitMinor <= 0) {
                throw new ApiException(422, 'PRICE_INVALID', __('pricing.errors.PRICE_INVALID'));
            }
        }

        [$productId, $variantId, $sellableType, $sellableId] = $this->resolveSellable($input);

        $customerGroup = $input['customer_group'] ?? $tier?->customer_group;
        if ($customerGroup !== null
            && ! in_array($customerGroup, array_column(CustomerPricingGroup::cases(), 'value'), true)) {
            throw new ApiException(422, 'GROUP_INVALID', __('pricing.errors.GROUP_INVALID'));
        }

        $validFrom = $input['valid_from'] ?? $tier?->valid_from ?? null;
        $validTo = $input['valid_to'] ?? $tier?->valid_to ?? null;
        if ($validFrom !== null && $validTo !== null && $validFrom >= $validTo) {
            throw new ApiException(422, 'WINDOW_INVALID', __('pricing.errors.WINDOW_INVALID'));
        }

        if ($tier === null) {
            $tier = new VolumePriceTier;
            $tier->created_by = $actor->id;
            $tier->version = 1;
        }

        $tier->fill([
            'price_list_id' => $list->id,
            'sellable_type' => $sellableType,
            'sellable_id' => $sellableId,
            'product_id' => $productId,
            'variant_id' => $variantId,
            'min_qty' => $minQty,
            'max_qty' => $maxQty,
            'percent' => $percent,
            'unit_price_minor' => $unitMinor,
            'currency' => config('lumex.pricing.currency', 'AMD'),
            'customer_group' => $customerGroup,
            'is_active' => (bool) ($input['is_active'] ?? $tier->is_active ?? true),
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
        ]);

        DB::transaction(function () use ($actor, $tier, $created): void {
            $this->assertNoOverlap($tier);

            $tier->updated_by = $actor->id;
            $tier->save();

            if (! $created) {
                $this->bumpVersion($tier);
            }

            PricingRevision::bump('global'); // ladder changed → quotes stale (§24)
        });

        $tier->refresh();

        $this->emit(
            $this->request,
            AuditEvent::VolumeTierUpdated,
            'volume_tier.updated',
            'volume_tier',
            (string) $tier->id,
            [(string) $tier->product_id],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version'])->all()),
            auditMeta: ['list_code' => $list->code, 'min_qty' => $minQty, 'created' => $created],
            version: (int) $tier->version,
        );

        return ['tier' => $tier, 'created' => $created];
    }

    /** Overlapping active ladders in one scope group are refused (§11). */
    private function assertNoOverlap(VolumePriceTier $tier): void
    {
        $clash = VolumePriceTier::query()
            ->when($tier->id !== null, fn ($q) => $q->whereKeyNot($tier->id))
            ->where('is_active', true)
            ->where('price_list_id', $tier->price_list_id)
            ->where('sellable_type', $tier->sellable_type)
            ->where('sellable_id', $tier->sellable_id)
            ->when($tier->customer_group === null,
                fn ($q) => $q->whereNull('customer_group'),
                fn ($q) => $q->where('customer_group', $tier->customer_group))
            ->where(fn ($q) => $q->whereNull('valid_to')->orWhere('valid_to', '>', now()))
            ->get()
            ->first(fn (VolumePriceTier $other): bool => $this->windowsOverlap($tier, $other));

        if ($clash !== null) {
            throw new ApiException(409, 'TIER_OVERLAP', __('pricing.errors.TIER_OVERLAP'));
        }
    }

    private function windowsOverlap(VolumePriceTier $a, VolumePriceTier $b): bool
    {
        // Open-ended bounds: -inf / +inf.
        $aMin = Qty::of($a->min_qty);
        $aMax = $a->max_qty === null ? null : Qty::of($a->max_qty);
        $bMin = Qty::of($b->min_qty);
        $bMax = $b->max_qty === null ? null : Qty::of($b->max_qty);

        $aStartsBeforeBEnds = $bMax === null || Qty::cmp($aMin, $bMax) < 0;
        $bStartsBeforeAEnds = $aMax === null || Qty::cmp($bMin, $aMax) < 0;

        return $aStartsBeforeBEnds && $bStartsBeforeAEnds;
    }

    /**
     * @param  array<string, mixed>  $input
     * @return array{0: int, 1: int|null, 2: string|null, 3: int|null}
     */
    private function resolveSellable(array $input): array
    {
        $type = $input['sellable_type'] ?? null;
        $id = $input['sellable_id'] ?? null;

        if ($type === null || $id === null) {
            // List-wide ladder: every sellable of the list shares it.
            $productId = (int) ($input['product_id'] ?? 0);

            if ($productId > 0 && Product::query()->whereKey($productId)->doesntExist()) {
                throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('pricing.errors.SELLABLE_NOT_FOUND'));
            }

            return [$productId, null, null, null];
        }

        if ($type === InventoryBalance::SELLABLE_PRODUCT) {
            $product = Product::query()->whereKey((int) $id)->first()
                ?? throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('pricing.errors.SELLABLE_NOT_FOUND'));

            return [(int) $product->id, null, $type, (int) $product->id];
        }

        if ($type === InventoryBalance::SELLABLE_VARIANT) {
            $variant = ProductVariant::query()->with('product')->whereKey((int) $id)->first();

            if ($variant === null || $variant->product === null) {
                throw new ApiException(422, 'SELLABLE_NOT_FOUND', __('pricing.errors.SELLABLE_NOT_FOUND'));
            }

            return [(int) $variant->product->id, (int) $variant->id, $type, (int) $variant->id];
        }

        throw new ApiException(422, 'SELLABLE_INVALID', __('pricing.errors.SELLABLE_INVALID'));
    }
}
