<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\DeletePromotion;
use App\Actions\Pricing\TransitionPromotion;
use App\Actions\Pricing\UpsertPromotion;
use App\Enums\PromotionStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminPromotionQueryRequest;
use App\Http\Requests\PromotionTransitionRequest;
use App\Http\Requests\UpsertPromotionRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PromotionResource;
use App\Models\Promotion;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Promotion administration (Backend V5 §12–§17 / §29).
 *
 * Campaigns are authored and driven through the unified engine — there is no
 * generic "set status" write; lifecycle moves go through TransitionPromotion so
 * stored status stays a faithful record of operator intent while pricing reads the
 * window-derived effective status (§17). Authoring is gated by `discounts`, with
 * daily offers additionally reachable via `content.merchandising` (§20), all
 * resolved inside PromotionPolicy.
 */
final class AdminPromotionController extends Controller
{
    public function __construct(
        private readonly UpsertPromotion $upsert,
        private readonly TransitionPromotion $transition,
        private readonly DeletePromotion $delete,
    ) {}

    public function index(AdminPromotionQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Promotion::class);

        // The list is the editor's read model: PromotionResource only renders the
        // rule set when the relations are already loaded (Model::shouldBeStrict
        // forbids lazy loads), so eager loading here is what keeps `targets` /
        // `benefits` from answering null on every row.
        $query = Promotion::query()->with(['translations', 'targets', 'conditions', 'benefits']);

        if (($q = $request->input('q')) !== null && trim((string) $q) !== '') {
            $like = '%'.trim((string) $q).'%';
            $query->where('reference', 'like', $like);
        }
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if ($request->has('dailyOffer')) {
            $query->where('is_daily_offer', $request->boolean('dailyOffer'));
        }
        if ($request->boolean('active')) {
            $query->whereIn('status', [PromotionStatus::Active, PromotionStatus::Scheduled]);
        }

        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'priority' => $query->orderBy('priority')->orderBy('id'),
            'priority_desc' => $query->orderByDesc('priority')->orderBy('id'),
            'window' => $query->orderBy('starts_at')->orderBy('id'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (Promotion $p) => PromotionResource::make($p)->resolve($request),
        ));
    }

    public function show(Request $request, Promotion $promotion): JsonResponse
    {
        $this->authorize('view', $promotion);

        $promotion->loadRuleSet();

        return response()->json(['promotion' => PromotionResource::make($promotion)->resolve($request)]);
    }

    public function store(UpsertPromotionRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Promotion::class);

        $result = $this->upsert->handle($actor, $request->payload());

        return response()->json([
            'promotion' => $this->resource($result['promotion'], $request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertPromotionRequest $request, Promotion $promotion): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $promotion);

        $result = $this->upsert->handle($actor, $request->payload(), $promotion);

        return response()->json([
            'promotion' => $this->resource($result['promotion'], $request),
            'created' => (bool) $result['created'],
        ]);
    }

    /** POST /admin/pricing/promotions/{promotion}/transition — explicit lifecycle (§29). */
    public function transition(PromotionTransitionRequest $request, Promotion $promotion): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('transition', $promotion);

        $updated = $this->transition->handle(
            $actor,
            $promotion,
            $request->action(),
            $request->input('expectedVersion'),
        );

        return response()->json(['promotion' => $this->resource($updated, $request)]);
    }

    public function destroy(Request $request, Promotion $promotion): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $promotion);

        $this->delete->handle($actor, $promotion, $request->input('expectedVersion'));

        return response()->json(['deleted' => true]);
    }

    /**
     * A write must answer with the rules it actually stored (BUG-017): the Discounts
     * worklist, the campaign editor and the promo-rule screen all read `targets` and
     * `benefits` back out of this projection, and PromotionResource can only render
     * relations that are already loaded.
     */
    private function resource(Promotion $promotion, Request $request): array
    {
        return PromotionResource::make($promotion->loadRuleSet())->resolve($request);
    }
}
