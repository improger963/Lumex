<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\UpsertTaxConfiguration;
use App\Http\Controllers\Controller;
use App\Http\Requests\UpsertTaxConfigurationRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\TaxConfigurationResource;
use App\Models\TaxConfiguration;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Tax configuration administration (Backend V5 §21 / §29).
 *
 * Admin-only via `taxConfig`. The engine fails closed when nothing is configured,
 * so the single-active-default rule and the VAT rate integrity checks live inside
 * UpsertTaxConfiguration; the controller authorises and projects only.
 */
final class AdminTaxController extends Controller
{
    public function __construct(
        private readonly UpsertTaxConfiguration $upsert,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', TaxConfiguration::class);

        $query = TaxConfiguration::query();

        if ($request->boolean('active')) {
            $query->where('is_active', true);
        }

        $query->orderByDesc('is_default')->orderByDesc('effective_from')->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (TaxConfiguration $t) => TaxConfigurationResource::make($t)->resolve($request),
        ));
    }

    public function show(Request $request, TaxConfiguration $taxConfiguration): JsonResponse
    {
        $this->authorize('view', $taxConfiguration);

        return response()->json(['tax' => TaxConfigurationResource::make($taxConfiguration)->resolve($request)]);
    }

    public function store(UpsertTaxConfigurationRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', TaxConfiguration::class);

        $result = $this->upsert->handle($actor, $request->payload());

        return response()->json([
            'tax' => TaxConfigurationResource::make($result['config'])->resolve($request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertTaxConfigurationRequest $request, TaxConfiguration $taxConfiguration): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $taxConfiguration);

        $result = $this->upsert->handle($actor, $request->payload(), $taxConfiguration);

        return response()->json([
            'tax' => TaxConfigurationResource::make($result['config'])->resolve($request),
            'created' => (bool) $result['created'],
        ]);
    }
}
