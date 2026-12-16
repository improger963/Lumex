<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\DeletePromotion;
use App\Actions\Pricing\TransitionPromotion;
use App\Actions\Pricing\UpsertDailyOffer;
use App\Http\Controllers\Controller;
use App\Http\Requests\PromotionTransitionRequest;
use App\Http\Requests\UpsertDailyOfferRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PromotionResource;
use App\Models\Promotion;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Daily-offer configuration (Backend V5 §20 / §29).
 *
 * Daily offers are ordinary promotions flagged `is_daily_offer` and produced by
 * the SAME unified engine — this controller only offers the merchandising-shaped
 * authoring surface (one sellable, one line benefit) and the explicit lifecycle
 * verbs. Nothing here bypasses pricing precedence: the engine treats a daily
 * offer exactly like any other campaign once stored (§12/§17).
 */
final class AdminDailyOfferController extends Controller
{
    public function __construct(
        private readonly UpsertDailyOffer $upsert,
        private readonly TransitionPromotion $transition,
        private readonly DeletePromotion $delete,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Promotion::class);

        $query = Promotion::query()->where('is_daily_offer', true);

        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'priority' => $query->orderBy('display_priority')->orderBy('id'),
            'window' => $query->orderBy('starts_at')->orderBy('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (Promotion $p) => PromotionResource::make($p)->resolve($request),
        ));
    }

    public function show(Request $request, Promotion $dailyOffer): JsonResponse
    {
        $this->authorize('view', $dailyOffer);

        $dailyOffer->load(['translations', 'targets', 'conditions', 'benefits']);

        return response()->json(['dailyOffer' => PromotionResource::make($dailyOffer)->resolve($request)]);
    }

    public function store(UpsertDailyOfferRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Promotion::class);

        $result = $this->upsert->handle($actor, $request->payload());

        return response()->json([
            'dailyOffer' => PromotionResource::make($result['promotion'])->resolve($request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertDailyOfferRequest $request, Promotion $dailyOffer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $dailyOffer);

        $result = $this->upsert->handle($actor, $request->payload(), $dailyOffer);

        return response()->json([
            'dailyOffer' => PromotionResource::make($result['promotion'])->resolve($request),
            'created' => (bool) $result['created'],
        ]);
    }

    public function transition(PromotionTransitionRequest $request, Promotion $dailyOffer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('transition', $dailyOffer);

        $updated = $this->transition->handle(
            $actor,
            $dailyOffer,
            $request->action(),
            $request->input('expectedVersion'),
        );

        return response()->json(['dailyOffer' => PromotionResource::make($updated)->resolve($request)]);
    }

    public function destroy(Request $request, Promotion $dailyOffer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $dailyOffer);

        $this->delete->handle($actor, $dailyOffer, $request->input('expectedVersion'));

        return response()->json(['deleted' => true]);
    }
}
