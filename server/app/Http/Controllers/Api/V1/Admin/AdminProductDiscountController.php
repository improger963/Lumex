<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\DeletePromotion;
use App\Actions\Pricing\TransitionPromotion;
use App\Actions\Pricing\UpsertPromotion;
use App\Domain\Money;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use App\Models\Promotion;
use App\Models\PromotionBenefit;
use App\Models\PromotionTarget;
use App\Models\User;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\UnitPrice;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;

/**
 * Product-level discount worklist (Backend V5 §12 / §26).
 *
 * There is no `products.discount` column and this controller does not invent one:
 * a product discount IS a promotion whose non-exclusion targets include that
 * product, so the page is a projection over the unified engine. Money is resolved
 * by PricingEngine with the authorised admin-preview context (§26 bypasses
 * visibility, never pricing) — the numbers here are the same ones the storefront
 * would compute, not a second implementation of them.
 *
 * The candidate set is bounded by "products named by a campaign", which is the
 * worklist the operator is actually looking at, so the ordering and status filters
 * (they depend on the *winning* target campaign per product, not on a column) are
 * applied after projection and paginated in memory. Nothing is capped or truncated:
 * the whole worklist is walked, exactly as the retired browser engine did.
 */
final class AdminProductDiscountController extends Controller
{
    /** Discount statuses in the order the operator expects to triage them. */
    private const STATUS_PRIORITY = [
        'active' => 0,
        'scheduled' => 1,
        'inactive' => 2,
        'expired' => 3,
    ];

    private const EXPIRING_WINDOW_SECONDS = 7 * 24 * 60 * 60;

    /** Benefit types the Discounts worklist can express as a per-unit reduction. */
    private const LINE_BENEFITS = [PromotionBenefitType::Percent, PromotionBenefitType::Fixed, PromotionBenefitType::SalePrice];

    public function __construct(
        private readonly PricingEngine $pricing,
        private readonly UpsertPromotion $upsert,
        private readonly TransitionPromotion $transition,
        private readonly DeletePromotion $delete,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Promotion::class);

        /** @var User $actor */
        $actor = $request->user();

        $rows = $this->project($request, $actor, $this->candidates($request));

        $rows = $this->narrow($request, $rows);
        $rows = $this->order($rows);

        return $this->paginate($request, $rows);
    }

    /**
     * POST /admin/pricing/product-discounts/bulk
     *
     * Bulk lifecycle for product discounts. Each id is resolved to the campaign the
     * Discounts page is actually showing for that product — the winning product
     * target — and driven through the same audited Actions the campaign editor
     * uses. No price is ever written here.
     *
     * - `activate`  → TransitionPromotion(activate); an already-live campaign is left alone.
     * - `deactivate`→ TransitionPromotion(pause); a campaign that is not pricing is left alone.
     * - `remove`    → the product is dropped from a shared campaign; a campaign that
     *                 exists only for this product is archived and then retired, so
     *                 usage history survives (§24) and the removal stays a deliberate
     *                 two-step rather than a silent vanishing of a live price.
     */
    public function bulk(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Promotion::class);

        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:500'],
            'ids.*' => ['required', 'integer', 'min:1'],
            'action' => ['required', 'string', 'in:activate,deactivate,remove'],
        ]);

        /** @var User $actor */
        $actor = $request->user();

        $ids = array_values(array_unique(array_map('intval', $data['ids'])));
        $products = $this->candidates($request, $ids)->get();

        $touched = [];
        $failed = [];

        // Resolve every target campaign first and authorise the whole batch before a
        // single write happens: PromotionPolicy::update is the same `discounts` grant the
        // campaign editor enforces, and a partial bulk would be worse than a refusal.
        $plan = [];

        foreach ($products as $product) {
            $promotion = $this->winningCampaign($product);

            if ($promotion === null) {
                $failed[] = ['id' => (string) $product->id, 'reason' => 'NO_DISCOUNT'];

                continue;
            }

            $this->authorize('update', $promotion);
            $plan[] = [$product, $promotion];
        }

        foreach ($plan as [$product, $promotion]) {
            try {
                match ($data['action']) {
                    'activate' => $this->activate($actor, $promotion),
                    'deactivate' => $this->deactivate($actor, $promotion),
                    'remove' => $this->removeTarget($actor, $product, $promotion),
                };
                $touched[] = (int) $product->id;
            } catch (\Throwable $e) {
                $failed[] = [
                    'id' => (string) $product->id,
                    'reason' => $e instanceof ApiException ? $e->errorCode : 'TRANSITION_FAILED',
                ];
            }
        }

        $updated = $touched === []
            ? []
            : $this->order($this->project($request, $actor, $this->candidates($request, $touched)));

        return response()->json(['updated' => $updated, 'failed' => $failed]);
    }

    /* ---------------------------------------------------------------------
     |  Projection
     | ------------------------------------------------------------------ */

    /**
     * Products named by at least one real campaign. Daily offers are excluded:
     * they are a storefront merchandising surface (§20) with their own editor and
     * must not be triaged as product discounts.
     */
    private function candidates(Request $request, ?array $restrictTo = null): Builder
    {
        $query = Product::query()
            ->whereHas('promotions', fn (Builder $q) => $q->where('is_daily_offer', false))
            ->with(['category:id,slug', 'brand:id,slug,name', 'translations', 'images', 'variants',
                'promotions.benefits', 'promotions.targets', 'promotions.translations']);

        if ($restrictTo !== null) {
            $query->whereIn('products.id', $restrictTo);
        }

        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.$q.'%';
            $query->where(function (Builder $w) use ($q, $like): void {
                $w->where('sku', 'like', $like)
                    ->orWhere('slug', 'like', $like)
                    ->orWhere('manufacturer_model', 'like', $like)
                    ->orWhere('id', is_numeric($q) ? (int) $q : -1)
                    ->orWhereHas('translations', fn (Builder $t) => $t->where('name', 'like', $like));
            });
        }

        return $query;
    }

    /**
     * Resolve every candidate through the pricing engine in one batch and assemble
     * the AdminProduct discount contract.
     *
     * @return array<string, array<string, mixed>> keyed by product id
     */
    private function project(Request $request, User $actor, Builder $query): array
    {
        $products = $query->get();

        if ($products->isEmpty()) {
            return [];
        }

        // Admin preview: an operator with the discounts grant sees the price a
        // *generic* buyer would get, with visibility rules bypassed so unpublished
        // rows still resolve (§26). No coupon, no buyer-specific list.
        $ctx = PricingContext::forUser($actor, null, null, true);

        $lines = $products->map(fn (Product $p): array => ['type' => 'product', 'id' => (int) $p->id])->all();
        $prices = $this->pricing->priceCatalog($lines, $ctx);

        $canSeeCost = $actor->canPermission('products.costPrice');
        $rows = [];

        foreach ($products as $product) {
            $unit = $prices['product:'.$product->id] ?? null;
            $campaign = $this->winningCampaign($product);
            $discount = $this->discountBlock($campaign, $unit);

            if ($discount === []) {
                continue;
            }

            $price = $this->priceBlock($unit);

            $rows[(string) $product->id] = array_merge(
                ProductResource::make($product, $canSeeCost)->resolve($request),
                $discount,
                $price,
            );
        }

        return $rows;
    }

    /**
     * The campaign the Discounts page manages for this product: lowest priority
     * number wins, newest record breaks a tie — the precedence the engine applies
     * to line-level benefits (§13).
     */
    private function winningCampaign(Product $product): ?Promotion
    {
        return $product->promotions
            ->filter(fn (Promotion $p): bool => ! $p->is_daily_offer)
            ->sortByDesc('id')
            ->sortBy('priority')
            ->first();
    }

    /**
     * @return array<string, mixed>
     */
    private function discountBlock(?Promotion $campaign, ?UnitPrice $unit): array
    {
        if ($campaign === null) {
            return [];
        }

        $benefit = $this->lineBenefit($campaign);

        if ($benefit === null) {
            // A campaign that names the product but grants free shipping or a
            // subtotal reduction is real, but it is not a per-unit discount and has
            // no unit reduction to display, so it is not a Discounts row.
            return [];
        }

        $status = $this->discountStatus($campaign->effectiveStatus());

        // `sale_price` replaces the unit price outright, so the equivalent per-unit
        // reduction is derived from the engine's own resolved base — never guessed.
        $saleDelta = $benefit->type === PromotionBenefitType::SalePrice && $unit !== null
            ? max(0, $unit->baseMinor - (int) $benefit->sale_price_minor)
            : null;

        $type = $benefit->type === PromotionBenefitType::Percent ? 'percent' : 'fixed';
        $value = match (true) {
            $benefit->type === PromotionBenefitType::Percent => (float) $benefit->percent,
            $benefit->type === PromotionBenefitType::Fixed => $this->major((int) $benefit->amount_minor),
            default => $this->major((int) $saleDelta),
        };

        $discount = [
            'type' => $type,
            'value' => $value,
            'active' => $status === 'active',
            'name' => [
                'hy' => $campaign->translationValue('title', 'hy') ?? $campaign->reference,
                'ru' => $campaign->translationValue('title', 'ru') ?? $campaign->reference,
            ],
            'campaignId' => (string) $campaign->id,
            'draft' => $campaign->status === PromotionStatus::Draft,
            'archived' => $campaign->status === PromotionStatus::Archived,
        ];

        if ($campaign->starts_at !== null) {
            $discount['startsAt'] = $campaign->starts_at->toIso8601String();
        }
        if ($campaign->ends_at !== null) {
            $discount['endsAt'] = $campaign->ends_at->toIso8601String();
        }

        return [
            'discount' => $discount,
            'discountStatus' => $status,
        ];
    }

    private function lineBenefit(Promotion $campaign): ?PromotionBenefit
    {
        return $campaign->benefits->first(
            fn (PromotionBenefit $b): bool => in_array($b->type, self::LINE_BENEFITS, true) && $this->benefitHasValue($b),
        );
    }

    /** A benefit row whose own value column is missing cannot be displayed as a discount. */
    private function benefitHasValue(PromotionBenefit $benefit): bool
    {
        return match ($benefit->type) {
            PromotionBenefitType::Percent => (int) $benefit->percent > 0,
            PromotionBenefitType::Fixed => (int) $benefit->amount_minor > 0,
            PromotionBenefitType::SalePrice => $benefit->sale_price_minor !== null,
            default => false,
        };
    }

    private function discountStatus(PromotionStatus $effective): string
    {
        return match ($effective) {
            PromotionStatus::Active => 'active',
            PromotionStatus::Scheduled => 'scheduled',
            PromotionStatus::Expired => 'expired',
            default => 'inactive',
        };
    }

    /**
     * Authoritative money for the row, straight from the engine. `originalPrice` is
     * the resolved base, `price` the lattice-rounded final unit price — both in major
     * units, matching ProductResource. `pricing` carries the full explanation chain
     * so the page never re-derives anything.
     *
     * @return array<string, mixed>
     */
    private function priceBlock(?UnitPrice $unit): array
    {
        if ($unit === null) {
            return [];
        }

        $summary = [
            'basePrice' => $this->major($unit->baseMinor),
            'effectivePrice' => $this->major($unit->finalMinor),
            'discountAmount' => $this->major($unit->discountMinor()),
            'discountPercent' => $unit->discountPercent(),
            'source' => $unit->source,
            'status' => $unit->status,
            'currency' => $unit->currency,
            'priceListCode' => $unit->priceListCode,
            'promotionId' => $unit->promotionId === null ? null : (string) $unit->promotionId,
            'startsAt' => $unit->startsAt?->toIso8601String(),
            'endsAt' => $unit->endsAt?->toIso8601String(),
            'tier' => $unit->tier,
            'applied' => $unit->applied,
            'rejected' => $unit->rejected,
        ];

        // The percentage the operator sees is the reduction the engine actually
        // applied, so a product carried by a broader category campaign that out-prioritises
        // its own discount never reports a stale number.
        return [
            'price' => $summary['effectivePrice'],
            'originalPrice' => $summary['basePrice'],
            'pricing' => $summary,
            'discountPercent' => $summary['discountPercent'],
            'activePromoSource' => $unit->source === 'none' ? null : $unit->source,
        ];
    }

    /* ---------------------------------------------------------------------
     |  Filter / sort / paginate
     | ------------------------------------------------------------------ */

    /**
     * @param  array<string, array<string, mixed>>  $rows
     * @return array<string, array<string, mixed>>
     */
    private function narrow(Request $request, array $rows): array
    {
        $type = (string) $request->input('type', '');
        $status = (string) $request->input('status', '');
        $now = time();

        return array_filter($rows, function (array $row) use ($request, $type, $status, $now): bool {
            $discount = $row['discount'] ?? null;

            if ($discount === null) {
                return false;
            }

            if ($type !== '' && $type !== 'all' && $discount['type'] !== $type) {
                return false;
            }
            if ($status !== '' && $status !== 'all' && ($row['discountStatus'] ?? null) !== $status) {
                return false;
            }
            if ($request->has('active')) {
                $want = $request->boolean('active');
                $isActive = ($row['discountStatus'] ?? null) === 'active';

                if ($want !== $isActive) {
                    return false;
                }
            }
            if ($request->boolean('expiringSoon')) {
                $endsAt = isset($discount['endsAt']) ? strtotime((string) $discount['endsAt']) : false;
                if ($endsAt === false || $endsAt <= $now || $endsAt > $now + self::EXPIRING_WINDOW_SECONDS) {
                    return false;
                }
                if (($row['discountStatus'] ?? null) !== 'active') {
                    return false;
                }
            }

            return true;
        });
    }

    /**
     * @param  array<string, array<string, mixed>>  $rows
     * @return list<array<string, mixed>>
     */
    private function order(array $rows): array
    {
        $list = array_values($rows);

        usort($list, static function (array $a, array $b): int {
            $pa = self::STATUS_PRIORITY[$a['discountStatus'] ?? 'inactive'] ?? 9;
            $pb = self::STATUS_PRIORITY[$b['discountStatus'] ?? 'inactive'] ?? 9;

            if ($pa !== $pb) {
                return $pa - $pb;
            }

            $ea = isset($a['discount']['endsAt']) ? strtotime((string) $a['discount']['endsAt']) : PHP_INT_MAX;
            $eb = isset($b['discount']['endsAt']) ? strtotime((string) $b['discount']['endsAt']) : PHP_INT_MAX;

            if ($ea !== $eb) {
                return $ea <=> $eb;
            }

            return strcmp((string) ($b['createdAt'] ?? ''), (string) ($a['createdAt'] ?? ''));
        });

        return $list;
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     */
    private function paginate(Request $request, array $rows): JsonResponse
    {
        $page = max(1, (int) $request->input('page', 1));
        $pageSize = min(max(1, (int) $request->input('pageSize', 20)), (int) config('lumex.pagination.max_per_page', 100));

        $paginator = new LengthAwarePaginator(
            array_slice($rows, ($page - 1) * $pageSize, $pageSize),
            count($rows),
            $pageSize,
            $page,
            ['path' => $request->url(), 'query' => $request->query()],
        );

        return response()->json(PaginatedResource::encode($paginator));
    }

    /* ---------------------------------------------------------------------
     |  Lifecycle
     | ------------------------------------------------------------------ */

    private function activate(User $actor, Promotion $promotion): void
    {
        if ($promotion->effectiveStatus() === PromotionStatus::Active) {
            return;
        }

        $this->transition->handle($actor, $promotion, 'activate');
    }

    private function deactivate(User $actor, Promotion $promotion): void
    {
        if (! in_array($promotion->status, [PromotionStatus::Active, PromotionStatus::Scheduled], true)) {
            return;
        }

        $this->transition->handle($actor, $promotion, 'pause');
    }

    /**
     * Drop this product from the campaign.
     *
     * UpsertPromotion replaces the whole rule set, so every other target — including
     * the explicit exclusions, which are a separate row kind — has to be replayed
     * verbatim or the edit would silently widen the campaign's reach (§14).
     */
    private function removeTarget(User $actor, Product $product, Promotion $promotion): void
    {
        // A bulk payload can name several products of one campaign; the projection
        // loaded those targets before the previous row dropped one, so re-read them
        // instead of replaying a stale set and quietly restoring the discount.
        $promotion->load('targets');

        $kept = $promotion->targets
            ->reject(fn (PromotionTarget $t): bool => ! $t->is_exclusion
                && $t->target_type === PromotionTargetType::Product
                && (int) $t->target_id === (int) $product->id)
            ->map(fn (PromotionTarget $t): array => $t->target_type === PromotionTargetType::CustomerGroup
                ? ['type' => $t->target_type->value, 'value' => (string) $t->target_key, 'exclude' => (bool) $t->is_exclusion]
                : ['type' => $t->target_type->value, 'id' => (int) $t->target_id, 'exclude' => (bool) $t->is_exclusion])
            ->values()
            ->all();

        $stillCoversSomething = $promotion->targets
            ->where('is_exclusion', false)
            ->reject(fn (PromotionTarget $t): bool => $t->target_type === PromotionTargetType::Product
                && (int) $t->target_id === (int) $product->id)
            ->isNotEmpty();

        if ($stillCoversSomething) {
            // Shared campaign: keep it alive, just stop it covering this product.
            $this->upsert->handle($actor, ['targets' => $kept], $promotion);

            return;
        }

        // Single-product campaign: retire it. Archive first so a live price stops
        // applying through an audited lifecycle move before the row is soft-deleted —
        // DeletePromotion deliberately refuses to remove something that is pricing.
        if ($promotion->status !== PromotionStatus::Archived) {
            $this->transition->handle($actor, $promotion, 'archive');
        }

        $this->delete->handle($actor, $promotion->fresh() ?? $promotion);
    }

    private function major(int $minorUnits): float
    {
        return (float) Money::fromMinorUnits($minorUnits)->toString();
    }
}
