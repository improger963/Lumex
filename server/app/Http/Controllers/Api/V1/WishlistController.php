<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\User;
use App\Models\WishlistItem;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

/**
 * Wishlist surface (V10 §2) — the persisted counterpart of the storefront's
 * favourite lists.
 *
 * Scopes are the client-owned `owner_key` values:
 *   - `guest:{visitorId}` — a device-local list the server merely persists;
 *     anyone holding the visitor id can read it, exactly like the demo store,
 *     because it grants no account access.
 *   - `user:{userId}` — an account list: readable/writable only by its owner
 *     or staff holding the `customers` capability (support tools).
 *
 * Every product id is validated against the real catalog before it is stored,
 * so a wishlist can never reference a record the storefront cannot resolve.
 */
final class WishlistController extends Controller
{
    /** GET /wishlist?ownerKey=... — the scope's product ids, newest first. */
    public function index(Request $request): JsonResponse
    {
        $ownerKey = $this->ownerKey($request->query('ownerKey'));
        $this->authorizeScope($request, $ownerKey);

        return response()->json([
            'items' => $this->productIds(WishlistItem::query()->where('owner_key', $ownerKey)),
        ]);
    }

    /** POST /wishlist {ownerKey, productId} — add/remove, returns the full list. */
    public function toggle(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'ownerKey' => 'required|string|max:100',
            'productId' => 'required|integer|min:1',
        ]);
        if ($validator->fails()) {
            throw new ApiException(422, 'VALIDATION_ERROR', $validator->errors()->first());
        }

        $ownerKey = $this->ownerKey($request->input('ownerKey'));
        $this->authorizeScope($request, $ownerKey);

        $productId = (int) $request->input('productId');
        if (! Product::query()->whereKey($productId)->exists()) {
            throw new ApiException(404, 'PRODUCT_NOT_FOUND', 'Product does not exist');
        }

        $existing = WishlistItem::query()
            ->where('owner_key', $ownerKey)
            ->where('product_id', $productId)
            ->first();

        if ($existing !== null) {
            $existing->delete();
            $added = false;
        } else {
            WishlistItem::query()->create([
                'owner_key' => $ownerKey,
                'product_id' => $productId,
            ]);
            $added = true;
        }

        return response()->json([
            'added' => $added,
            'items' => $this->productIds(WishlistItem::query()->where('owner_key', $ownerKey)),
        ]);
    }

    /**
     * POST /wishlist/merge {guestOwnerKey, userId} — folds a guest device list
     * into the account list on login, skipping duplicates. Mirrors the demo
     * merge so the storefront keeps one behaviour in both modes.
     */
    public function merge(Request $request): JsonResponse
    {
        $validator = Validator::make($request->all(), [
            'guestOwnerKey' => 'required|string|max:100',
            'userId' => 'required|integer|min:1',
        ]);
        if ($validator->fails()) {
            throw new ApiException(422, 'VALIDATION_ERROR', $validator->errors()->first());
        }

        /** @var User $actor */
        $actor = $request->user();
        $userId = (int) $request->input('userId');
        if ((int) $actor->id !== $userId && ! $actor->canPermission('customers')) {
            throw new ApiException(403, 'FORBIDDEN', 'Wishlist merge access denied');
        }

        $guestKey = $this->ownerKey($request->input('guestOwnerKey'));
        if (! str_starts_with($guestKey, 'guest:')) {
            throw new ApiException(422, 'INVALID_OWNER', 'Only a guest scope can be merged');
        }

        $targetKey = "user:{$userId}";
        $existing = WishlistItem::query()
            ->where('owner_key', $targetKey)
            ->pluck('product_id')
            ->flip();

        foreach (WishlistItem::query()->where('owner_key', $guestKey)->cursor() as $row) {
            if ($existing->has($row->product_id)) {
                continue;
            }
            WishlistItem::query()->updateOrCreate(
                ['owner_key' => $targetKey, 'product_id' => $row->product_id],
            );
        }

        WishlistItem::query()->where('owner_key', $guestKey)->delete();

        return response()->json([
            'items' => $this->productIds(WishlistItem::query()->where('owner_key', $targetKey)),
        ]);
    }

    /**
     * @return array<string>
     */
    private function productIds($query): array
    {
        return $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->pluck('product_id')
            ->map(fn ($id) => (string) $id)
            ->all();
    }

    private function ownerKey(mixed $raw): string
    {
        $key = trim((string) $raw);
        if (! preg_match('/^(guest:[A-Za-z0-9\-_.]+|user:\d{1,19})$/', $key)) {
            throw new ApiException(422, 'INVALID_OWNER', 'ownerKey must be guest:{id} or user:{id}');
        }

        return $key;
    }

    private function authorizeScope(Request $request, string $ownerKey): void
    {
        if (str_starts_with($ownerKey, 'guest:')) {
            return;
        }

        $actor = $request->user();
        $targetId = (int) substr($ownerKey, strlen('user:'));
        if ($actor === null || ((int) $actor->id !== $targetId && ! $actor->canPermission('customers'))) {
            throw new ApiException(403, 'FORBIDDEN', 'Wishlist access denied');
        }
    }
}
