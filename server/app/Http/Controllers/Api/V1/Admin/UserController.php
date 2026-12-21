<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\CreateStaffUser;
use App\Actions\LogoutAllDevices;
use App\Actions\UpdateUser;
use App\Enums\AccountStatus;
use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminCreateUserRequest;
use App\Http\Requests\AdminListUsersRequest;
use App\Http\Requests\AdminUpdateUserRequest;
use App\Http\Resources\UserResource;
use App\Models\Order;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Admin user management (identity §10).
 *
 * Every action first passes UserPolicy via `authorizeResourceActions`; the
 * Actions then enforce the LAST_ADMIN / privilege-escalation guards so the
 * server never depends on the caller honoring the UI.
 *
 * GET    /admin/users                    list + search + role/status filters
 * GET    /admin/users/order-stats        per-customer order count + lifetime value
 * POST   /admin/users                    create a staff account
 * GET    /admin/users/{id}                read one (with admin fields)
 * PATCH  /admin/users/{id}                update role/status/notes
 * POST   /admin/users/{id}/revoke-sessions  kick the user off all devices
 */
final class UserController extends Controller
{
    public function __construct(
        private readonly CreateStaffUser $createStaff,
        private readonly UpdateUser $updateUser,
        private readonly LogoutAllDevices $logoutAll,
    ) {}

    public function index(AdminListUsersRequest $request): JsonResponse
    {
        $this->authorize('viewAny', User::class);

        $filters = $request->validated();
        $perPage = (int) ($filters['pageSize'] ?? config('lumex.pagination.per_page', 25));

        $query = User::query()
            ->with('roles')
            ->when(
                isset($filters['q']) && $filters['q'] !== '',
                fn ($q) => $q->where(function (Builder $inner) use ($filters): void {
                    $term = (string) $filters['q'];
                    $inner->where('name', 'like', "%{$term}%")
                        ->orWhere('email', 'like', "%{$term}%")
                        ->orWhere('phone', 'like', "%{$term}%");
                }),
            )
            ->when(
                isset($filters['role']) && $filters['role'] !== '',
                fn ($q) => $q->whereHas('roles', fn (Builder $r) => $r->where('roles.name', $filters['role'])),
            )
            ->when(
                isset($filters['status']) && $filters['status'] !== '',
                function (Builder $q) use ($filters): void {
                    // 'blocked' is the directory's own grouping — the same
                    // projection UserResource publishes (`blocked => status !==
                    // active`) — so it matches every non-active state instead
                    // of silently dropping archived accounts from the filter.
                    $filters['status'] === 'blocked'
                        ? $q->whereIn('status', [AccountStatus::Suspended->value, AccountStatus::Archived->value])
                        : $q->where('status', $filters['status']);
                },
            )
            ->orderByDesc('created_at');

        $paginator = $query->paginate($perPage)->withQueryString();

        return response()->json([
            'items' => $paginator
                ->getCollection()
                ->map(fn (User $u) => UserResource::make($u, true)->resolve($request))
                ->all(),
            'page' => $paginator->currentPage(),
            'pageSize' => $paginator->perPage(),
            'total' => $paginator->total(),
            'totalPages' => $paginator->lastPage(),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $user = User::query()->with('roles')->findOrFail($id);
        $this->authorize('view', $user);

        return response()->json(UserResource::make($user, true)->resolve($request));
    }

    /**
     * Lifetime value per customer, computed once over the whole orders table.
     *
     * The directory shows these two columns on every row, so they arrive as one map
     * instead of a subquery per page. A cancelled order still counts as history but
     * contributes nothing to the money: "returned" is a delivery dimension here, not
     * an order status, so it is deliberately not filtered.
     *
     * @return JsonResponse {userId: {count: int, ltv: float}}
     */
    public function orderStats(): JsonResponse
    {
        $this->authorize('viewAny', User::class);

        $rows = Order::query()
            ->selectRaw(
                'user_id,'
                .' count(*) as order_count,'
                .' coalesce(sum(case when status = ? then 0 else total_minor end), 0) as lifetime_minor',
                [OrderStatus::Cancelled->value],
            )
            ->whereNotNull('user_id')
            ->groupBy('user_id')
            ->get();

        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row->user_id] = [
                'count' => (int) $row->order_count,
                'ltv' => round(((int) $row->lifetime_minor) / 100, 2),
            ];
        }

        return response()->json($out);
    }

    public function store(AdminCreateUserRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', User::class);

        $user = $this->createStaff->handle($actor, $request->validated());
        $user->load('roles');

        return response()->json(UserResource::make($user, true)->resolve($request), 201);
    }

    public function update(AdminUpdateUserRequest $request, int $id): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = User::query()->with('roles')->findOrFail($id);
        $this->authorize('update', $target);

        $updated = $this->updateUser->handle($actor, $target, $request->validated());
        $updated->load('roles');

        return response()->json(UserResource::make($updated, true)->resolve($request));
    }

    public function revokeSessions(Request $request, int $id): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $target = User::query()->findOrFail($id);
        $this->authorize('revokeSessions', $target);

        // Admin revoking someone else's sessions never kicks the caller.
        $keepCurrent = $actor->is($target);
        $count = $this->logoutAll->handle($target, includeCurrent: ! $keepCurrent, actor: $actor);

        return response()->json(['revoked' => $count]);
    }
}
