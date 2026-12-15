<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\CreateStaffUser;
use App\Actions\LogoutAllDevices;
use App\Actions\UpdateUser;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminCreateUserRequest;
use App\Http\Requests\AdminListUsersRequest;
use App\Http\Requests\AdminUpdateUserRequest;
use App\Http\Resources\UserResource;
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
                fn ($q) => $q->where('status', $filters['status']),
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
        $count = $this->logoutAll->handle($target, includeCurrent: ! $keepCurrent);

        return response()->json(['revoked' => $count]);
    }
}
