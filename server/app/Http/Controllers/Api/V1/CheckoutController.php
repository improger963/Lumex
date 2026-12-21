<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Order\PlaceOrder;
use App\Events\ShopperEvent;
use App\Http\Controllers\Concerns\BuildsCartView;
use App\Http\Controllers\Concerns\ResolvesCartIdentity;
use App\Http\Controllers\Controller;
use App\Http\Requests\BeginCheckoutRequest;
use App\Http\Requests\PlaceOrderRequest;
use App\Http\Requests\UpdateCheckoutRequest;
use App\Http\Resources\CheckoutResource;
use App\Http\Resources\OrderResource;
use App\Models\Cart;
use App\Models\CheckoutSession;
use App\Models\Order;
use App\Models\User;
use App\Services\Cart\CartEngine;
use App\Services\Checkout\CheckoutEngine;
use App\Services\Communication\GuestIdentity;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Checkout HTTP surface (Backend V6 §11-§17 / §32). Opens a session against the
 * caller's live cart, records delivery/payment/contact selections (each
 * re-validated server-side), quotes authoritatively and — through PlaceOrder —
 * performs the single atomic placement. The delivery window and payment
 * processing are honest boundaries: no date is fabricated (§12) and no money is
 * captured (§13); those belong to Backend V7. Session uuids are opaque handles,
 * ownership is re-asserted on every call (§36).
 */
final class CheckoutController extends Controller
{
    use BuildsCartView;
    use ResolvesCartIdentity;

    public function __construct(
        private readonly CheckoutEngine $checkout,
        private readonly CartEngine $cart,
        private readonly PlaceOrder $placeOrder,
        private readonly GuestIdentity $guestIdentity,
    ) {}

    /** POST /checkout — open (or resume) a session for the caller's cart. */
    public function begin(BeginCheckoutRequest $request): JsonResponse
    {
        [$user, $guest, $cart] = $this->cartIdentity($request);
        $session = $this->checkout->begin($user, $cart, $guest);

        if ($session->wasRecentlyCreated || $request->has('contact')) {
            $input = array_filter([
                'contact_name' => $request->input('contact.name'),
                'contact_phone' => $request->input('contact.phone'),
                'contact_email' => $request->input('contact.email'),
            ], static fn ($v): bool => $v !== null);
            if ($input !== []) {
                $session = $this->checkout->update($session, $input, $user);
            }
        }

        $this->signalCheckout($user, $session);

        return $this->session($request, $session, $user, 201);
    }

    /** PATCH /checkout/{session} — update selections; a change invalidates the quote (§11). */
    public function update(UpdateCheckoutRequest $request, string $session): JsonResponse
    {
        [$user, $guest, $model] = $this->resolveSession($request, $session);
        $this->checkout->update($model, $request->passesData(), $user);

        $this->signalCheckout($user, $model);

        return $this->session($request, $model, $user);
    }

    /** POST /checkout/{session}/quote — authoritative quotation; surfaces material change (§14). */
    public function quote(Request $request, string $session): JsonResponse
    {
        [$user, $guest, $model] = $this->resolveSession($request, $session);
        $out = $this->checkout->quote($model, $user);

        return $this->session($request, $model, $user, 200, $out);
    }

    /** POST /checkout/{session}/place — the atomic, idempotent placement (§15-§17). */
    public function place(PlaceOrderRequest $request, string $session): JsonResponse
    {
        [$user, $guest, $model] = $this->resolveSession($request, $session);

        // Audit D10 — the visitor identity on a guest order is the identity this
        // browser may be bound to: the one it is already bound to, or a brand new
        // one the server establishes here. A visitor id that belongs to another
        // browser is neither written onto the order nor turned into the bell
        // credential that would let its owner read this guest's notifications.
        $visitorId = $user === null
            ? $this->guestIdentity->effectiveVisitorId($request, $request->input('visitorId'))
            : null;

        $context = $request->placementContext();

        // The order carries the identity the server vouches for — and only that
        // one. A refused claim is written as "no guest identity", never as the
        // name the caller typed.
        $context['visitor_id'] = $visitorId;

        $out = $this->placeOrder->handle(
            $model,
            $user,
            $guest,
            (string) $request->input('idempotencyKey'),
            $context,
        );

        /** @var Order $order */
        $order = $out['order'];
        $order->load(['items', 'addresses', 'statusHistory']);

        $body = [
            'order' => OrderResource::make($order, admin: false)->resolve($request),
            'replayed' => $out['replayed'],
        ];

        // §30 — the guest's scoped tracking credential is handed back exactly once,
        // to the session owner who placed it; it never appears on any other read.
        if ($user === null && $order->user_id === null && $order->guest_access_token !== null) {
            $body['trackingToken'] = (string) $order->guest_access_token;
        }

        // Audit F08 — placement is where a guest identity is genuinely established,
        // so this is where the bell's server-bound guest cookie is issued. The bound
        // value is the visitor identity the server just persisted on the order, not
        // a string echoed back from the request.
        if ($user === null && $visitorId !== null) {
            $this->guestIdentity->apply($request, $visitorId, true);
        }

        return response()->json($body, $out['replayed'] ? 200 : 201);
    }

    /**
     * @return array{0: ?User, 1: ?string, 2: Cart}
     */
    private function cartIdentity(Request $request): array
    {
        $user = $this->shopper($request);
        $guest = $user === null ? $this->guestToken($request) : null;

        return [$user, $guest, $this->cart->resolve($user, $guest)];
    }

    /**
     * @return array{0: ?User, 1: ?string, 2: CheckoutSession}
     */
    private function resolveSession(Request $request, string $uuid): array
    {
        $user = $this->shopper($request);
        $guest = $user === null ? $this->guestToken($request) : null;

        /** @var CheckoutSession $session */
        $session = CheckoutSession::query()->where('uuid', $uuid)->firstOrFail();
        $this->checkout->assertOwnership($session, $user, $guest);

        return [$user, $guest, $session];
    }

    /**
     * Render a checkout payload. When no fresh quotation was computed this call,
     * fall back to the stored snapshots so the client still sees the current state.
     *
     * @param  array<string,mixed>|null  $out
     */
    private function session(Request $request, CheckoutSession $session, ?User $user, int $status = 200, ?array $out = null): JsonResponse
    {
        $payload = $out ?? ['session' => $session];

        if ($out !== null) {
            $payload['cart'] = $this->buildCartView($this->cart, $session->cart, $user);
        }

        return response()->json(CheckoutResource::make($payload)->resolve($request), $status);
    }

    /**
     * A checkout write (begin/update) is a material state change: notify the
     * shopper's own devices on the private channel. Guests have no authorized
     * channel, so the signal is skipped and only the cart/quote reads stay honest (§39).
     */
    private function signalCheckout(?User $user, CheckoutSession $session): void
    {
        if ($user === null) {
            return;
        }

        event(new ShopperEvent(
            broadcastType: 'checkout.updated',
            entityIds: [(string) $session->uuid],
            customerUserId: $user->id,
            actor: $user,
            hint: ['reason' => 'checkout'],
            changedFields: ['checkout'],
        ));
    }
}
