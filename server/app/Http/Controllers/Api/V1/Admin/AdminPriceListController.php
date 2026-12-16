<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\ReplacePriceListItems;
use App\Actions\Pricing\RetirePriceList;
use App\Actions\Pricing\UpsertPriceList;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminPriceListQueryRequest;
use App\Http\Requests\ReplacePriceListItemsRequest;
use App\Http\Requests\UpsertPriceListRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PriceListResource;
use App\Models\PriceList;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Price-list administration (Backend V5 §07 / §29).
 *
 * Lists are the base-price authority the engine reads first (§08). Everything is
 * admin-gated by the `priceLists` capability through the policy; whole-set item
 * replacement is a list write and never partially merges. Retiring soft-closes a
 * list without deleting its history (§07).
 */
final class AdminPriceListController extends Controller
{
    public function __construct(
        private readonly UpsertPriceList $upsert,
        private readonly RetirePriceList $retire,
        private readonly ReplacePriceListItems $replace,
    ) {}

    public function index(AdminPriceListQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', PriceList::class);

        $query = PriceList::query();

        if (($q = $request->input('q')) !== null && trim((string) $q) !== '') {
            $like = '%'.trim((string) $q).'%';
            $query->where(fn ($w) => $w->where('name', 'like', $like)->orWhere('code', 'like', $like));
        }
        if (($type = $request->input('type')) !== null && $type !== '') {
            $query->where('type', $type);
        }
        if ($request->boolean('active')) {
            $query->where('is_active', true);
        }

        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'priority' => $query->orderBy('priority')->orderBy('id'),
            'code' => $query->orderBy('code'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (PriceList $l) => PriceListResource::make($l)->resolve($request),
        ));
    }

    public function show(Request $request, PriceList $priceList): JsonResponse
    {
        $this->authorize('view', $priceList);

        $priceList->load(['items', 'tiers']);

        return response()->json(['priceList' => PriceListResource::make($priceList)->resolve($request)]);
    }

    public function store(UpsertPriceListRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', PriceList::class);

        $result = $this->upsert->handle($actor, $request->payload());

        return response()->json([
            'priceList' => PriceListResource::make($result['list'])->resolve($request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertPriceListRequest $request, PriceList $priceList): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $priceList);

        $result = $this->upsert->handle($actor, $request->payload(), $priceList);

        return response()->json([
            'priceList' => PriceListResource::make($result['list'])->resolve($request),
            'created' => (bool) $result['created'],
        ]);
    }

    public function retire(Request $request, PriceList $priceList): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('retire', $priceList);

        $list = $this->retire->handle($actor, $priceList, $request->input('expectedVersion'));

        return response()->json(['priceList' => PriceListResource::make($list)->resolve($request)]);
    }

    /** PUT /admin/pricing/price-lists/{priceList}/items — whole-set replacement (§07). */
    public function items(ReplacePriceListItemsRequest $request, PriceList $priceList): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('manageItems', $priceList);

        $result = $this->replace->handle($actor, $priceList, $request->items(), $request->input('expectedVersion'));

        $priceList->load('items');

        return response()->json([
            'priceList' => PriceListResource::make($priceList)->resolve($request),
            'replaced' => (int) $result['replaced'],
            'removed' => (int) $result['removed'],
        ]);
    }
}
