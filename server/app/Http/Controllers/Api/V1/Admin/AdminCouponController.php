<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\DeleteCoupon;
use App\Actions\Pricing\ReleaseCoupon;
use App\Actions\Pricing\UpsertCoupon;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminCouponQueryRequest;
use App\Http\Requests\UpsertCouponRequest;
use App\Http\Resources\CouponReservationResource;
use App\Http\Resources\CouponResource;
use App\Http\Resources\PaginatedResource;
use App\Models\Coupon;
use App\Models\CouponReservation;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Coupon administration (Backend V5 §18 / §29).
 *
 * Codes are created/edited under the `coupons` capability; benefit math and the
 * per-user/usage limits are enforced inside UpsertCoupon. Reservation oversight
 * lists live holds and lets staff release a stuck one — the only checkout-boundary
 * write V5 exposes, since consumption stays in V6 (§19/§39).
 */
final class AdminCouponController extends Controller
{
    public function __construct(
        private readonly UpsertCoupon $upsert,
        private readonly DeleteCoupon $delete,
        private readonly ReleaseCoupon $release,
    ) {}

    public function index(AdminCouponQueryRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Coupon::class);

        $query = Coupon::query();

        if (($q = $request->input('q')) !== null && trim((string) $q) !== '') {
            $query->where('code', 'like', '%'.trim((string) $q).'%');
        }
        if ($request->has('active')) {
            $query->where('is_active', $request->boolean('active'));
        }
        if (($benefit = $request->input('benefitType')) !== null && $benefit !== '') {
            $query->where('benefit_type', $benefit);
        }

        match ((string) $request->input('sort', 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'code' => $query->orderBy('code'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (Coupon $c) => CouponResource::make($c)->resolve($request),
        ));
    }

    public function show(Request $request, Coupon $coupon): JsonResponse
    {
        $this->authorize('view', $coupon);

        $coupon->load('targets');

        return response()->json(['coupon' => CouponResource::make($coupon)->resolve($request)]);
    }

    public function store(UpsertCouponRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', Coupon::class);

        $result = $this->upsert->handle($actor, $request->payload(), null, $request->targets());

        return response()->json([
            'coupon' => CouponResource::make($result['coupon'])->resolve($request),
            'created' => (bool) $result['created'],
        ], 201);
    }

    public function update(UpsertCouponRequest $request, Coupon $coupon): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $coupon);

        $result = $this->upsert->handle($actor, $request->payload(), $coupon, $request->targets());

        return response()->json([
            'coupon' => CouponResource::make($result['coupon'])->resolve($request),
            'created' => (bool) $result['created'],
        ]);
    }

    public function destroy(Request $request, Coupon $coupon): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $coupon);

        $this->delete->handle($actor, $coupon, $request->input('expectedVersion'));

        return response()->json(['deleted' => true]);
    }

    /** GET /admin/pricing/coupon-reservations — live holds oversight (§19). */
    public function reservations(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CouponReservation::class);

        $query = CouponReservation::query()->with(['coupon:id,code', 'user:id,name,email']);

        if (($couponId = $request->input('couponId')) !== null && $couponId !== '') {
            $query->where('coupon_id', (int) $couponId);
        }
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }

        $query->orderByDesc('reserved_at')->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (CouponReservation $r) => CouponReservationResource::make($r)->resolve($request),
        ));
    }

    /** POST /admin/pricing/coupon-reservations/{reservation}/release — staff release (§19). */
    public function release(Request $request, CouponReservation $reservation): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('view', $reservation);

        $result = $this->release->handle($actor, $reservation, (string) $request->input('reason', 'admin'));

        return response()->json(['reservation' => CouponReservationResource::make($result['reservation'])->resolve($request)]);
    }
}
