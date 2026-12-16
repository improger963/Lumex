<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Order\AmendOrder;
use App\Actions\Order\CancelOrder;
use App\Http\Controllers\Controller;
use App\Http\Requests\AmendOrderRequest;
use App\Http\Requests\CancelOrderRequest;
use App\Http\Resources\OrderResource;
use App\Http\Resources\PaginatedResource;
use App\Models\Order;
use App\Models\User;
use App\Support\OrderCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Customer order self-service (Backend V6 §29 / §30). A shopper sees only their
 * OWN linked orders (user_id match) — never another account's, and the admin-only
 * commercial evidence is structurally absent (OrderResource admin=false). Guests
 * reach a single order through the token-scoped track endpoint, which is access,
 * not a listing (§30). Self-cancel runs the same CancelOrder Action as staff, so
 * restocking/coupon rules are identical; the policy confines it to a still-open,
 * owned order (§26).
 */
final class AccountOrderController extends Controller
{
    private const RELATIONS = ['items', 'addresses', 'statusHistory'];

    public function __construct(
        private readonly CancelOrder $cancel,
        private readonly AmendOrder $amend,
        private readonly OrderCache $cache,
    ) {}

    /** GET /account/orders — the shopper's own order history, newest first. */
    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        // Private, identity-segmented read cache (§38): a customer's order list is
        // keyed to their own id and busted on any order write; MySQL stays
        // authoritative for placement.
        $segment = $this->cache->ownerSegment($user->id, null);
        $signature = $segment.':'.md5(json_encode([
            (string) $request->input('status', ''),
            (int) $request->input('page', 1),
            (int) $request->input('pageSize', 20),
        ]));

        /** @var array<string,mixed> $body */
        $body = $this->cache->remember(
            OrderCache::FAMILY_ORDER,
            $signature,
            $this->cache->ttl(OrderCache::FAMILY_ORDER),
            function () use ($request, $user): array {
                // No viewAny here: that grant is the admin directory. A customer's list is
                // scoped strictly to their own user_id — authorization IS the ownership filter.
                $query = Order::query()
                    ->where('user_id', $user->id)
                    ->with(['items:id,order_id', 'addresses:id,order_id']);

                if (($status = $request->input('status')) !== null && $status !== '') {
                    $query->where('status', $status);
                }

                $query->orderByDesc('placed_at')->orderByDesc('id');

                $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
                $paginator = $query->paginate(max($perPage, 1))->withQueryString();

                return PaginatedResource::encode(
                    $paginator,
                    fn (Order $o) => OrderResource::make($o, admin: false, detail: false)->resolve($request),
                );
            },
        );

        return response()->json($body);
    }

    /** GET /account/orders/{order} — one owned order, full customer projection. */
    public function show(Request $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);
        $order->load(self::RELATIONS);

        return response()->json([
            'order' => OrderResource::make($order, admin: false)->resolve($request),
        ]);
    }

    /** POST /account/orders/{order}/cancel — self-service cancellation (§26). */
    public function cancel(CancelOrderRequest $request, Order $order): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->authorize('cancel', $order);

        $out = $this->cancel->handle(
            $order,
            $user,
            (string) $request->input('reasonCode'),
            $request->input('note'),
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
        );

        $out['order']->load(self::RELATIONS);

        return response()->json([
            'order' => OrderResource::make($out['order'], admin: false)->resolve($request),
            'replayed' => $out['replayed'],
            'restocked' => $out['restocked'] ?? false,
        ]);
    }

    /** PATCH /account/orders/{order} — non-commercial amendment (§27). */
    public function amend(AmendOrderRequest $request, Order $order): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $this->authorize('amend', $order);

        $out = $this->amend->handle(
            $order,
            $user,
            $request->passesData(),
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
        );

        $out['order']->load(self::RELATIONS);

        return response()->json([
            'order' => OrderResource::make($out['order'], admin: false)->resolve($request),
            'changed' => $out['changed'],
        ]);
    }

    /**
     * GET /orders/track/{orderNumber} — public, guest-order status lookup gated by
     * the scoped access token (§30). Returns NOTHING unless the token matches, so
     * order numbers are not enumerable.
     */
    public function track(Request $request, string $orderNumber): JsonResponse
    {
        $data = $request->validate([
            'token' => ['required', 'string', 'max:64'],
        ]);

        /** @var Order|null $order */
        $order = Order::query()
            ->where('order_number', $orderNumber)
            ->whereNotNull('guest_access_token')
            ->with(self::RELATIONS)
            ->first();

        // Constant-time token compare; a mismatch or a customer (non-guest) order both 404.
        if ($order === null || ! hash_equals((string) $order->guest_access_token, $data['token'])) {
            abort(404);
        }

        return response()->json([
            'order' => OrderResource::make($order, admin: false)->resolve($request),
        ]);
    }
}
