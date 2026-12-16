<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Order\AmendOrder;
use App\Actions\Order\CancelOrder;
use App\Actions\Order\FulfillOrder;
use App\Actions\Order\TransitionOrderStatus;
use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\AdminOrderListRequest;
use App\Http\Requests\AmendOrderRequest;
use App\Http\Requests\CancelOrderRequest;
use App\Http\Requests\FulfillOrderRequest;
use App\Http\Requests\OrderTransitionRequest;
use App\Http\Resources\OrderResource;
use App\Http\Resources\PaginatedResource;
use App\Models\Order;
use App\Models\User;
use App\Support\OrderCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Administrative order console (Backend V6 §29 / §35). Staff list and drive the
 * four independent state dimensions through dedicated, policy-gated verbs — never
 * a blind status PATCH. Each mutation delegates to the SAME Action the customer
 * surface uses, so lifecycle rules are identical across channels. The full
 * commercial projection (admin=true) is rendered only behind `orders`; COGS rides
 * on the separate products.costPrice gate inside OrderResource (§36).
 */
final class AdminOrderController extends Controller
{
    private const RELATIONS = [
        'items', 'addresses', 'statusHistory', 'pricingSnapshot',
        'allocations.warehouse:id,name', 'cancellation', 'notes', 'documents', 'user:id,name,email',
    ];

    public function __construct(
        private readonly TransitionOrderStatus $transition,
        private readonly CancelOrder $cancel,
        private readonly FulfillOrder $fulfill,
        private readonly AmendOrder $amend,
        private readonly OrderCache $cache,
    ) {}

    /** GET /admin/orders — filterable, paginated order directory. */
    public function index(AdminOrderListRequest $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);
        $data = $request->validated();

        // Staff order directory is cached in a private admin family, busted on any
        // order write (§38). The signature folds in the COGS visibility flag so a
        // cost-restricted operator never receives a cached cost-bearing page.
        $costed = $request->user() instanceof User && $request->user()->canPermission('products.costPrice');
        $signature = md5(json_encode([$data, 'costed' => $costed]).'|'.(int) $request->input('page', 1));

        /** @var array<string,mixed> $body */
        $body = $this->cache->remember(
            OrderCache::FAMILY_ADMIN_ORDER,
            $signature,
            $this->cache->ttl(OrderCache::FAMILY_ADMIN_ORDER),
            fn (): array => $this->buildIndex($request, $data),
        );

        return response()->json($body);
    }

    /**
     * GET /admin/orders/counters — status-column counters for the console header.
     * Cheap aggregate, cached in its own family and busted by bustAdminOrderViews (§38).
     */
    public function counters(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Order::class);

        /** @var array<string,mixed> $body */
        $body = $this->cache->remember(
            OrderCache::FAMILY_STATUS_COUNT,
            'all',
            $this->cache->ttl(OrderCache::FAMILY_STATUS_COUNT),
            function (): array {
                $rows = Order::query()
                    ->selectRaw('status, payment_status, fulfillment_status, COUNT(*) as c')
                    ->groupBy('status', 'payment_status', 'fulfillment_status')
                    ->get();

                $status = $payment = $fulfillment = [];
                foreach (OrderStatus::cases() as $case) {
                    $status[$case->value] = 0;
                }
                foreach ($rows as $r) {
                    $status[$r->status->value] = ($status[$r->status->value] ?? 0) + (int) $r->c;
                    $payment[$r->payment_status->value] = ($payment[$r->payment_status->value] ?? 0) + (int) $r->c;
                    $fulfillment[$r->fulfillment_status->value] = ($fulfillment[$r->fulfillment_status->value] ?? 0) + (int) $r->c;
                }

                return [
                    'total' => array_sum($status),
                    'byStatus' => $status,
                    'byPaymentStatus' => $payment,
                    'byFulfillmentStatus' => $fulfillment,
                ];
            },
        );

        return response()->json($body);
    }

    /** @param  array<string,mixed>  $data  @return array<string,mixed> */
    private function buildIndex(Request $request, array $data): array
    {
        $query = Order::query()->with(['items:id,order_id', 'user:id,name,email']);

        foreach ([
            'status' => 'status',
            'paymentStatus' => 'payment_status',
            'fulfillmentStatus' => 'fulfillment_status',
            'source' => 'source',
            'deliveryMethod' => 'delivery_method',
            'paymentMethod' => 'payment_method',
        ] as $param => $column) {
            if (($v = $data[$param] ?? null) !== null && $v !== '') {
                $query->where($column, $v);
            }
        }

        if (($userId = $data['userId'] ?? null) !== null) {
            $query->where('user_id', (int) $userId);
        }
        if (! empty($data['from'])) {
            $query->whereDate('placed_at', '>=', $data['from']);
        }
        if (! empty($data['to'])) {
            $query->whereDate('placed_at', '<=', $data['to']);
        }
        if (! empty($data['openOnly']) && filter_var($data['openOnly'], FILTER_VALIDATE_BOOLEAN)) {
            $query->open();
        }
        if (($q = trim((string) ($data['q'] ?? ''))) !== '') {
            $like = '%'.str_replace(['%', '_'], ['\%', '\_'], $q).'%';
            $query->where(function ($w) use ($like): void {
                $w->where('order_number', 'like', $like)
                    ->orWhereHas('addresses', fn ($a) => $a->where('recipient_name', 'like', $like)
                        ->orWhere('phone', 'like', $like)->orWhere('email', 'like', $like));
            });
        }

        match ((string) ($data['sort'] ?? 'newest')) {
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            'number' => $query->orderBy('order_number'),
            'updated' => $query->orderByDesc('updated_at')->orderByDesc('id'),
            'amount' => $query->orderByDesc('total_minor'),
            default => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $perPage = min((int) ($data['pageSize'] ?? 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return PaginatedResource::encode(
            $paginator,
            fn (Order $o) => OrderResource::make($o, admin: true, detail: false)->resolve($request),
        );
    }

    /** GET /admin/orders/{order} — the full staff projection. */
    public function show(Request $request, Order $order): JsonResponse
    {
        $this->authorize('view', $order);
        $order->load(self::RELATIONS);

        $costed = $request->user() instanceof User && $request->user()->canPermission('products.costPrice');

        return response()->json([
            'order' => OrderResource::make($order, admin: true, detail: true, costed: $costed)->resolve($request),
        ]);
    }

    /** POST /admin/orders/{order}/status — a validated lifecycle transition (§21). */
    public function status(OrderTransitionRequest $request, Order $order): JsonResponse
    {
        $this->authorize('transition', $order);
        /** @var User $actor */
        $actor = $request->user();

        $out = $this->transition->handle(
            $order,
            OrderStatus::from((string) $request->input('to')),
            $actor,
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
            $request->input('reason'),
        );

        return $this->mutated($request, $out['order'], ['replayed' => $out['replayed']]);
    }

    /** POST /admin/orders/{order}/cancel — restock + release, idempotent (§26). */
    public function cancel(CancelOrderRequest $request, Order $order): JsonResponse
    {
        $this->authorize('cancel', $order);
        /** @var User $actor */
        $actor = $request->user();

        $out = $this->cancel->handle(
            $order,
            $actor,
            (string) $request->input('reasonCode'),
            $request->input('note'),
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
        );

        return $this->mutated($request, $out['order'], ['replayed' => $out['replayed'], 'restocked' => $out['restocked'] ?? false]);
    }

    /** POST /admin/orders/{order}/fulfill — physical issue against reservations (§28). */
    public function fulfill(FulfillOrderRequest $request, Order $order): JsonResponse
    {
        $this->authorize('fulfill', $order);
        /** @var User $actor */
        $actor = $request->user();

        $out = $this->fulfill->handle(
            $order,
            $actor,
            $request->input('itemIds'),
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
        );

        return $this->mutated($request, $out['order'], $out);
    }

    /** PATCH /admin/orders/{order} — non-commercial amendment (§27). */
    public function amend(AmendOrderRequest $request, Order $order): JsonResponse
    {
        $this->authorize('amend', $order);
        /** @var User $actor */
        $actor = $request->user();

        $out = $this->amend->handle(
            $order,
            $actor,
            $request->passesData(),
            $request->input('expectedVersion') !== null ? (int) $request->input('expectedVersion') : null,
        );

        return $this->mutated($request, $out['order'], ['changed' => $out['changed']]);
    }

    /** @param  array<string,mixed>  $extra */
    private function mutated(Request $request, Order $order, array $extra): JsonResponse
    {
        $order->load(self::RELATIONS);
        $costed = $request->user() instanceof User && $request->user()->canPermission('products.costPrice');

        return response()->json(
            ['order' => OrderResource::make($order, admin: true, detail: true, costed: $costed)->resolve($request)] + $extra,
        );
    }
}
