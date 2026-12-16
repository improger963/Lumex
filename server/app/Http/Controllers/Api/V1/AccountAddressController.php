<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Order\AddressActions;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreAddressRequest;
use App\Http\Requests\UpdateAddressRequest;
use App\Http\Resources\CustomerAddressResource;
use App\Models\CustomerAddress;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer address book (Backend V6 §10 / §34). Owner-scoped CRUD over the saved
 * Armenia-first addresses checkout references. Every Action re-asserts ownership
 * and the optimistic version, and the policy backs it up — an id from another
 * account 403/404s rather than leaking. Orders snapshot these by value, so
 * editing here never rewrites placed history (§20).
 */
final class AccountAddressController extends Controller
{
    public function __construct(private readonly AddressActions $addresses) {}

    /** GET /account/addresses — the caller's saved addresses. */
    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $list = $this->addresses->list($user);

        return response()->json([
            'items' => CustomerAddressResource::collection($list)->resolve($request),
        ]);
    }

    /** POST /account/addresses — save a new address (§10). */
    public function store(StoreAddressRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $address = $this->addresses->create($user, $request->passesData());

        return response()->json([
            'address' => CustomerAddressResource::make($address)->resolve($request),
        ], 201);
    }

    /** GET /account/addresses/{address} — one owned address. */
    public function show(Request $request, CustomerAddress $address): JsonResponse
    {
        $this->authorize('view', $address);

        return response()->json([
            'address' => CustomerAddressResource::make($address)->resolve($request),
        ]);
    }

    /** PATCH /account/addresses/{address} — partial edit with version fence (§10). */
    public function update(UpdateAddressRequest $request, CustomerAddress $address): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->authorize('update', $address);

        $updated = $this->addresses->update(
            $user,
            $address,
            $request->passesData(),
            $request->input('expectedVersion'),
        );

        return response()->json([
            'address' => CustomerAddressResource::make($updated)->resolve($request),
        ]);
    }

    /** POST /account/addresses/{address}/default — promote to default (§10). */
    public function setDefault(Request $request, CustomerAddress $address): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->authorize('update', $address);

        $updated = $this->addresses->setDefault($user, $address);

        return response()->json([
            'address' => CustomerAddressResource::make($updated)->resolve($request),
        ]);
    }

    /** DELETE /account/addresses/{address} — soft-delete; a survivor is promoted (§10). */
    public function destroy(Request $request, CustomerAddress $address): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->authorize('delete', $address);

        $this->addresses->delete($user, $address);

        return response()->json(null, 204);
    }
}
