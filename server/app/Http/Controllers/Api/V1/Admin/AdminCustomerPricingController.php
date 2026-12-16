<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\AssignCustomerPricing;
use App\Actions\Pricing\RevokeCustomerPricing;
use App\Http\Controllers\Controller;
use App\Http\Requests\AssignCustomerPricingRequest;
use App\Http\Requests\RevokeCustomerPricingRequest;
use App\Http\Resources\CustomerPricingAssignmentResource;
use App\Http\Resources\PaginatedResource;
use App\Models\CustomerPricingAssignment;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Per-customer pricing assignments (Backend V5 §08–§10 / §29).
 *
 * A shopper can never self-declare a tier; only the admin `customerPricing`
 * capability binds a wholesale/VIP group or a customer-specific list. Assignments
 * are soft-revoked (history retained) and the engine reads the single live one per
 * customer at quote time (§08).
 */
final class AdminCustomerPricingController extends Controller
{
    public function __construct(
        private readonly AssignCustomerPricing $assign,
        private readonly RevokeCustomerPricing $revoke,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerPricingAssignment::class);

        $query = CustomerPricingAssignment::query()->with(['user:id,name,email', 'priceList:id,code,name']);

        if (($userId = $request->input('userId')) !== null && $userId !== '') {
            $query->where('user_id', (int) $userId);
        }
        if (($group = $request->input('group')) !== null && $group !== '') {
            $query->where('group', $group);
        }
        if ($request->boolean('live')) {
            $query->live();
        }

        $query->orderByDesc('assigned_at')->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (CustomerPricingAssignment $a) => CustomerPricingAssignmentResource::make($a)->resolve($request),
        ));
    }

    /** POST /admin/pricing/customers/{customer}/pricing — bind a live tier (§08). */
    public function store(AssignCustomerPricingRequest $request, User $customer): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', CustomerPricingAssignment::class);

        $assignment = $this->assign->handle($actor, $customer, $request->payload());

        $assignment->load(['user:id,name,email', 'priceList:id,code,name']);

        return response()->json(['assignment' => CustomerPricingAssignmentResource::make($assignment)->resolve($request)], 201);
    }

    /** POST /admin/pricing/customer-assignments/{assignment}/revoke — soft revoke (§08). */
    public function revoke(RevokeCustomerPricingRequest $request, CustomerPricingAssignment $assignment): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('revoke', $assignment);

        $updated = $this->revoke->handle($actor, $assignment, $request->reason(), $request->note());

        return response()->json(['assignment' => CustomerPricingAssignmentResource::make($updated)->resolve($request)]);
    }
}
