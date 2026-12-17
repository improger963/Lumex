<?php

namespace App\Http\Controllers\Api\V1;

use App\Events\ShopperEvent;
use App\Http\Controllers\Concerns\BuildsCartView;
use App\Http\Controllers\Concerns\ResolvesCartIdentity;
use App\Http\Controllers\Controller;
use App\Http\Requests\AddCartItemRequest;
use App\Http\Requests\CartCouponRequest;
use App\Http\Requests\UpdateCartItemRequest;
use App\Http\Resources\CartResource;
use App\Models\Cart;
use App\Models\User;
use App\Services\Cart\CartEngine;
use App\Support\OrderCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Shopping-cart HTTP surface (Backend V6 §04-§09 / §31). Thin by design: it
 * resolves the shopper identity, delegates every decision to CartEngine, and
 * renders through CartResource. It never prices, never reserves stock and never
 * trusts a client-supplied amount — the engine + PricingEngine own all of that.
 * Guests are carried by an opaque token (header/cookie); the same cart then
 * merges deterministically into the customer account on login (§07).
 */
final class CartController extends Controller
{
    use BuildsCartView;
    use ResolvesCartIdentity;

    public function __construct(
        private readonly CartEngine $cart,
        private readonly OrderCache $cache,
    ) {}

    /** GET /cart — the authoritative cart view for the caller. */
    public function show(Request $request): JsonResponse
    {
        $user = $this->shopper($request);
        $guest = $user === null ? $this->guestToken($request) : null;
        $cart = $this->cart->resolve($user, $guest);

        // Cached display summary, owner-segmented and busted synchronously on every
        // mutation (§38). Placement NEVER reads this — the engines re-quote live.
        return $this->respond($request, $cart, $user, cacheable: true);
    }

    /** POST /cart/items — add (or merge) a line. Never reserves stock (§08). */
    public function addItem(AddCartItemRequest $request): JsonResponse
    {
        [$user, $guest, $cart] = $this->identity($request);
        $this->cart->assertOwnership($cart, $user, $guest);

        if ($request->filled('sellableId')) {
            $this->cart->addItem(
                $cart,
                (string) $request->input('sellableType'),
                (int) $request->input('sellableId'),
                (string) $request->input('quantity'),
            );
        } else {
            $this->cart->addItemBySku($cart, (string) $request->input('sku'), (string) $request->input('quantity'));
        }

        $this->afterMutation($request, $cart, $user);

        return $this->respond($request, $cart, $user, 201);
    }

    /** PATCH /cart/items/{item} — set an exact quantity (§08). */
    public function updateItem(UpdateCartItemRequest $request, int $item): JsonResponse
    {
        [$user, $guest, $cart] = $this->identity($request);
        $this->cart->assertOwnership($cart, $user, $guest);

        $this->cart->updateItem($cart, $item, (string) $request->validated('quantity'));

        $this->afterMutation($request, $cart, $user);

        return $this->respond($request, $cart, $user);
    }

    /** DELETE /cart/items/{item} — remove a line. */
    public function removeItem(Request $request, int $item): JsonResponse
    {
        [$user, $guest, $cart] = $this->identity($request);
        $this->cart->assertOwnership($cart, $user, $guest);

        $this->cart->removeItem($cart, $item);

        $this->afterMutation($request, $cart, $user);

        return $this->respond($request, $cart, $user);
    }

    /** DELETE /cart — empty the cart, keep the identity. */
    public function clear(Request $request): JsonResponse
    {
        [$user, $guest, $cart] = $this->identity($request);
        $this->cart->assertOwnership($cart, $user, $guest);

        $this->cart->clear($cart);

        $this->afterMutation($request, $cart, $user);

        return $this->respond($request, $cart, $user);
    }

    /** PUT /cart/coupon — attach/detach a code; validated only at quote (§09/§25). */
    public function coupon(CartCouponRequest $request): JsonResponse
    {
        [$user, $guest, $cart] = $this->identity($request);
        $this->cart->assertOwnership($cart, $user, $guest);

        $this->cart->setCoupon($cart, $request->input('code'));

        $this->afterMutation($request, $cart, $user);

        return $this->respond($request, $cart, $user);
    }

    /**
     * POST /cart/merge — fold a guest cart into the authenticated account (§07).
     * Idempotent; a settled guest cart replays as a no-op. Auth required.
     */
    public function merge(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $guest = $this->guestToken($request);

        $out = $this->cart->mergeGuestCart($user, $guest);

        // The merged-into account cart changed: bust its summary and notify the
        // shopper's other devices (§38/§39).
        $this->afterMutation($request, $out['cart'], $user);

        $payload = $this->buildCartView($this->cart, $out['cart'], $user) + [
            'merged' => $out['merged'],
            'conflicts' => $out['conflicts'],
        ];

        return response()->json(CartResource::make($payload)->resolve($request), 200);
    }

    /**
     * @return array{0: ?User, 1: ?string, 2: Cart}
     */
    private function identity(Request $request): array
    {
        $user = $this->shopper($request);
        $guest = $user === null ? $this->guestToken($request) : null;

        return [$user, $guest, $this->cart->resolve($user, $guest)];
    }

    /**
     * Post-write side effects shared by every cart mutation: drop the owner's
     * cached summary (covers anonymous carts too, since the listener only knows
     * authenticated ids) and — for a signed-in shopper — emit a private cart.updated
     * signal so other devices invalidate (§38/§39).
     */
    private function afterMutation(Request $request, Cart $cart, ?User $user): void
    {
        $this->cache->forgetCart($this->cache->ownerSegment($user?->id, $cart->guest_token));

        if ($user !== null) {
            event(new ShopperEvent(
                broadcastType: 'cart.updated',
                entityIds: [(string) $cart->id],
                customerUserId: $user->id,
                actor: $user,
                hint: ['reason' => 'cart'],
                changedFields: ['cart'],
            ));
        }
    }

    private function respond(Request $request, Cart $cart, ?User $user, int $status = 200, bool $cacheable = false): JsonResponse
    {
        $body = $cacheable
            ? $this->cache->remember(
                OrderCache::FAMILY_CART,
                $this->cache->ownerSegment($user?->id, $cart->guest_token),
                $this->cache->ttl(OrderCache::FAMILY_CART),
                fn (): array => CartResource::make($this->buildCartView($this->cart, $cart, $user))->resolve($request),
            )
            : CartResource::make($this->buildCartView($this->cart, $cart, $user))->resolve($request);

        $response = response()->json($body, $status);

        // A brand-new guest cart must hand its token back so the next call is the same cart.
        $known = $this->guestToken($request);
        if ($cart->user_id === null && $cart->guest_token !== null && $cart->guest_token !== $known) {
            $response->withCookie($this->rememberGuestToken($request, $cart->guest_token));
            $response->headers->set('X-Cart-Token', (string) $cart->guest_token);
        }

        return $response;
    }
}
