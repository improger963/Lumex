<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Http\Resources\CustomerAddressResource;
use App\Http\Resources\PaginatedResource;
use App\Models\ChatConversation;
use App\Models\CustomerAddress;
use App\Models\CustomerNote;
use App\Models\CustomerPricingAssignment;
use App\Models\Order;
use App\Models\OrderAddress;
use App\Models\PaymentTransaction;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use UnitEnum;

/**
 * Customer directory and 360° overview (Backend V5 §08–§11 / V8.3.2 §3).
 *
 * The retired browser workspace assembled this screen from IndexedDB dumps and then
 * computed order counts, AOV, net completed totals and outstanding balances in JS.
 * That is duplicate business logic (§4): every figure below is one aggregate over the
 * authoritative rows, so the console, the receivables ledger and the reports cannot
 * disagree, and no page can show a number the backend did not produce.
 *
 * Two identities exist in the database and both belong on this screen:
 *   - `account` — a `users` row carrying the customer role (registered, editable);
 *   - `guest`   — orders placed without an account, addressed through
 *                 `order_addresses.recipient_name/phone` (read-only).
 * A guest is keyed by the normalized digits of its shipping phone because that is the
 * only stable contact key a placed order stores. Promoting a guest into an account is a
 * registration decision taken in the users console, never a side effect of browsing.
 *
 * "Group" is deliberately the *commercial* classification — the same live
 * `customer_pricing_assignments` row that {@see \App\Services\Pricing\PricingContext::forUser()}
 * resolves for the engine — falling back to order history. Phase 04 §2 retired
 * the marketing `customer_profiles.segment` classification with the advanced
 * CRM, so the commercial group is the only grouping fact on this screen.
 *
 * Amounts are integer luma in the database and are rendered to AMD major units only at
 * this boundary. A sum over no rows is 0: that is the true total, not a placeholder.
 */
class AdminCustomerDirectoryController extends Controller
{
    use FormatsMoney;

    /** Order statuses meaning the goods reached the customer (§ order lifecycle). */
    private const COMPLETED_STATUSES = [OrderStatus::Delivered->value, OrderStatus::Completed->value];

    /** Refund state meaning the money actually left the till. */
    private const SETTLED_REFUND_STATUSES = ['succeeded'];

    /** @var array{count: int, last: string|null} */
    private const NO_ORDERS = ['count' => 0, 'last' => null];

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerNote::class);

        $term = trim((string) $request->query('q', ''));
        $group = (string) $request->query('group', '');
        $source = (string) $request->query('source', '');

        $items = [];

        if ($source !== 'guest') {
            $items = array_merge($items, $this->accounts($term));
        }
        if ($source !== 'account') {
            $items = array_merge($items, $this->guests($term));
        }

        if ($group !== '' && $group !== 'all') {
            // Phase 04 §4 — "Regular" is the no-live-tier state: both
            // history-derived labels (new/returning) resolve to it.
            $matches = $group === 'regular'
                ? static fn (array $row): bool => in_array($row['group'] ?? null, ['new', 'returning'], true)
                : static fn (array $row): bool => ($row['group'] ?? null) === $group;
            $items = array_values(array_filter($items, $matches));
        }

        usort($items, static fn (array $a, array $b): int => strcmp(
            (string) ($b['lastOrderAt'] ?? ''),
            (string) ($a['lastOrderAt'] ?? ''),
        ));

        return $this->paged($request, $items);
    }

    /**
     * One overview row per identity: contact block, aggregates and linked history.
     *
     * GET /admin/crm/directory/overview?id=acc:17 | id=guest:12345678
     *
     * The directory's opaque id is the contract the console already has, so a list row
     * can be passed straight through without a second lookup.
     */
    public function overview(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerNote::class);

        $id = trim((string) $request->query('id', ''));
        $key = (string) Str::after($id, ':');

        abort_if($key === '', 404, 'Customer not found.');

        return Str::startsWith($id, 'acc:')
            ? $this->accountOverview((int) $key)
            : $this->guestOverview($key);
    }

    /**
     * PATCH /admin/crm/customers/{customer}
     *
     * Saves the contact block only. The commercial tier is not written here: it belongs
     * to `POST /admin/pricing/customers/{customer}/pricing`, which is gated by a separate
     * capability and audited, so browsing the CRM can never re-price a customer (§4).
     */
    public function update(Request $request, int $customer): JsonResponse
    {
        $this->authorize('create', CustomerNote::class);

        /** @var User|null $user */
        $user = User::query()->whereKey($customer)->first();
        abort_if($user === null, 404, 'Customer not found.');

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'min:2', 'max:120'],
            'phone' => ['nullable', 'string', 'max:32'],
            'email' => ['nullable', 'string', 'email:rfc,strict', 'max:190'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        if (array_key_exists('email', $data)) {
            $email = self::clean($data['email'] ?? null, lower: true);

            if ($email !== null && User::query()->where('email', $email)->whereKeyNot($customer)->exists()) {
                abort(409, 'This email already belongs to another account.');
            }

            $user->email = $email;
        }

        if (array_key_exists('name', $data)) {
            $user->name = (string) self::clean($data['name']);
        }
        if (array_key_exists('phone', $data)) {
            $user->phone = self::clean($data['phone']);
        }
        if (array_key_exists('notes', $data)) {
            $user->admin_note = self::clean($data['notes']);
        }

        $user->save();

        return response()->json([
            'data' => [
                'id' => 'acc:'.$customer,
                'userId' => (string) $customer,
                'name' => $user->name,
                'phone' => (string) ($user->phone ?? ''),
                'email' => $user->email ?: null,
                'notes' => $user->admin_note ?: null,
                'source' => 'account',
                'linked' => true,
            ],
        ]);
    }

    // ── Directory rows ───────────────────────────────────────────────────────

    /**
     * @return list<array<string, mixed>>
     */
    private function accounts(string $term): array
    {
        /** @var Collection<int, User> $users */
        $users = User::query()
            ->select('id', 'name', 'email', 'phone', 'status', 'created_at')
            ->whereHas('roles', static fn (Builder $q): Builder => $q->where('roles.name', 'customer'))
            ->when($term !== '', static function (Builder $q) use ($term): void {
                $digits = self::phoneDigits($term);
                $q->where(static function (Builder $inner) use ($term, $digits): void {
                    $inner->where('name', 'like', "%{$term}%")
                        ->orWhere('email', 'like', "%{$term}%")
                        ->orWhere('phone', 'like', "%{$term}%");
                    if ($digits !== '') {
                        $inner->orWhere('phone', 'like', "%{$digits}%");
                    }
                });
            })
            ->orderBy('name')
            ->get();

        if ($users->isEmpty()) {
            return [];
        }

        $ids = $users->modelKeys();
        $stats = $this->orderStatsByOwner('user_id', $ids);
        $tiers = $this->livePricingGroups($ids);

        return $users->map(static function (User $user) use ($stats, $tiers): array {
            $row = $stats[$user->id] ?? self::NO_ORDERS;

            return [
                'id' => 'acc:'.$user->id,
                'userId' => (string) $user->id,
                'name' => $user->name,
                'phone' => (string) ($user->phone ?? ''),
                'email' => $user->email ?: null,
                'group' => $tiers[$user->id] ?? ($row['count'] > 0 ? 'returning' : 'new'),
                // Phase 04 §3 — the account status is a directory fact, never a
                // CRM classification: active / suspended / archived.
                'accountStatus' => self::backingValue($user->status),
                'source' => 'account',
                'linked' => true,
                'orderCount' => $row['count'],
                'lastOrderAt' => $row['last'],
            ];
        })->all();
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function guests(string $term): array
    {
        /** @var Collection<int, OrderAddress> $grouped */
        $grouped = $this->guestOrderQuery()
            ->selectRaw('order_addresses.phone AS phone')
            ->selectRaw('COUNT(DISTINCT orders.id) AS order_count')
            ->selectRaw('MAX(orders.created_at) AS last_order_at')
            ->groupBy('order_addresses.phone')
            ->get();

        // Same phone typed differently (`+374 12 345 678` / `012345678`) is one contact,
        // so the SQL groups are folded on normalized digits before anything is displayed.
        /** @var array<string, array{phone: string, count: int, last: Carbon|null}> $folded */
        $folded = [];

        foreach ($grouped as $row) {
            $key = self::phoneDigits((string) $row->phone);

            if ($key === '') {
                continue;
            }

            $last = $row->last_order_at === null ? null : Carbon::parse($row->last_order_at);
            $current = $folded[$key] ?? null;
            $count = (int) $row->order_count + ($current['count'] ?? 0);
            $newest = $current !== null && $current['last'] !== null
                && ($last === null || $current['last']->greaterThan($last));

            $folded[$key] = [
                'phone' => $newest ? $current['phone'] : (string) $row->phone,
                'count' => $count,
                'last' => $newest ? $current['last'] : $last,
            ];
        }

        if ($folded === []) {
            return [];
        }

        $contacts = $this->guestContactRows(array_column($folded, 'phone'));
        $items = [];

        foreach ($folded as $key => $entry) {
            $contact = $contacts[$key] ?? null;
            $name = trim((string) ($contact?->recipient_name ?? ''));
            $email = $contact?->email ? (string) $contact->email : null;

            if ($term !== '' && ! self::matches($term, $name, $email, $entry['phone'], $key)) {
                continue;
            }

            $items[] = [
                'id' => 'guest:'.$key,
                'userId' => null,
                // A guest with no recipient name on file is listed by phone; inventing a
                // name for an order that never carried one would be fabricating a record.
                'name' => $name !== '' ? $name : (string) $entry['phone'],
                'phone' => (string) $entry['phone'],
                'email' => $email,
                'group' => $entry['count'] > 0 ? 'returning' : 'new',
                // A guest has no account — the status is null, never invented.
                'accountStatus' => null,
                'source' => 'guest',
                'linked' => false,
                'orderCount' => $entry['count'],
                'lastOrderAt' => $entry['last']?->toIso8601String(),
            ];
        }

        return $items;
    }

    // ── Overview rows ────────────────────────────────────────────────────────

    private function accountOverview(int $customer): JsonResponse
    {
        abort_if($customer <= 0, 404, 'Customer not found.');

        /** @var User|null $user */
        $user = User::query()
            ->select('id', 'name', 'email', 'phone', 'status', 'admin_note', 'created_at', 'updated_at')
            ->whereKey($customer)
            ->first();

        abort_if($user === null, 404, 'Customer not found.');

        /** @var Collection<int, Order> $orders */
        $orders = Order::query()
            ->select('id', 'order_number', 'status', 'payment_status', 'total_minor', 'created_at')
            ->where('user_id', $customer)
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        $tier = $this->livePricingGroups([$customer])[$customer] ?? null;
        // Phase 04 §4 — show the effective pricing source: an individually
        // assigned commercial price list outranks the generic tier label.
        $priceListCode = $this->livePriceListCodes([$customer])[$customer] ?? null;
        $completed = $this->completedStats('user_id', [$customer]);

        return response()->json([
            'data' => $this->overviewPayload(
                identity: [
                    'id' => 'acc:'.$customer,
                    'userId' => (string) $customer,
                    'name' => $user->name,
                    'phone' => (string) ($user->phone ?? ''),
                    'email' => $user->email ?: null,
                    'notes' => $user->admin_note ?: null,
                    'accountStatus' => self::backingValue($user->status),
                    'source' => 'account',
                    'linked' => true,
                    'createdAt' => $user->created_at?->toIso8601String(),
                    'updatedAt' => $user->updated_at?->toIso8601String(),
                ],
                group: $tier,
                priceListCode: $priceListCode,
                stats: $this->orderStatsByOwner('user_id', [$customer])[$customer] ?? self::NO_ORDERS,
                completed: $completed,
                netMinor: max(0, $completed['net_minor'] - $this->refundedMinor('user_id', [$customer])),
                // Phase 03 — outstanding comes from orders vs succeeded payments.
                outstandingMinor: $this->outstandingMinor('user_id', $customer),
                orders: $orders,
                addresses: CustomerAddress::query()
                    ->where('user_id', $customer)
                    ->orderByDesc('is_default')
                    ->orderBy('label')
                    ->get()
                    ->map(static fn (CustomerAddress $address): array => CustomerAddressResource::make($address)->resolve(request()))
                    ->all(),
                conversations: ChatConversation::query()
                    ->select('id', 'status', 'visitor_name', 'last_message_at')
                    ->where('user_id', $customer)
                    ->orderByDesc('last_message_at')
                    ->limit(50)
                    ->get()
                    ->map(static fn (ChatConversation $c): array => [
                        'id' => (string) $c->id,
                        'status' => self::backingValue($c->status),
                        'visitorName' => $c->visitor_name,
                        'lastMessageAt' => $c->last_message_at?->toIso8601String(),
                    ])
                    ->all(),
            ),
        ]);
    }

    private function guestOverview(string $digits): JsonResponse
    {
        $orderIds = $this->guestOrderIds($digits);

        abort_if($orderIds === [], 404, 'Customer not found.');

        $completed = $this->completedStats('id', $orderIds);

        /** @var OrderAddress|null $contact */
        $contact = $this->guestOrderQuery()
            ->select('order_addresses.phone', 'order_addresses.recipient_name', 'order_addresses.email')
            ->whereIn('orders.id', $orderIds)
            ->orderByDesc('orders.created_at')
            ->first();

        /** @var Collection<int, Order> $orders */
        $orders = Order::query()
            ->select('id', 'order_number', 'status', 'payment_status', 'total_minor', 'created_at')
            ->whereIn('id', $orderIds)
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        $phone = (string) ($contact?->phone ?? $digits);
        $name = trim((string) ($contact?->recipient_name ?? ''));

        return response()->json([
            'data' => $this->overviewPayload(
                identity: [
                    'id' => 'guest:'.$digits,
                    'userId' => null,
                    'name' => $name !== '' ? $name : $phone,
                    'phone' => $phone,
                    'email' => $contact?->email ? (string) $contact->email : null,
                    'notes' => null,
                    'accountStatus' => null,
                    'source' => 'guest',
                    'linked' => false,
                    'createdAt' => null,
                    'updatedAt' => null,
                ],
                group: null,
                priceListCode: null,
                stats: $this->orderStatsByIds($orderIds),
                completed: $completed,
                netMinor: max(0, $completed['net_minor'] - $this->refundedMinor('id', $orderIds)),
                // Guest orders carry no receivable customer_id, so there is no ledger row to
                // read a balance from. null stops the UI rendering a balance it does not have.
                outstandingMinor: null,
                orders: $orders,
                addresses: [],
                conversations: [],
            ),
        ]);
    }

    // ── Aggregates ───────────────────────────────────────────────────────────

    /**
     * Lifetime order count and last order date, one grouped query per owner column.
     * Cancelled orders are excluded, matching the CRM profile stamp already served by
     * `AdminCustomerCrmController::showProfile()` so the two screens never disagree.
     *
     * @param  list<int>  $ownerIds
     * @return array<int, array{count: int, last: string|null}>
     */
    private function orderStatsByOwner(string $column, array $ownerIds): array
    {
        if ($ownerIds === []) {
            return [];
        }

        return Order::query()
            ->selectRaw($column.' AS owner_id')
            ->selectRaw('COUNT(*) AS order_count')
            ->selectRaw('MAX(created_at) AS last_order_at')
            ->whereIn($column, $ownerIds)
            ->where('status', '!=', OrderStatus::Cancelled->value)
            ->groupBy($column)
            ->get()
            ->mapWithKeys(static fn ($row): array => [(int) $row->owner_id => [
                'count' => (int) $row->order_count,
                'last' => $row->last_order_at === null ? null : Carbon::parse($row->last_order_at)->toIso8601String(),
            ]])
            ->all();
    }

    /**
     * @param  list<int>  $orderIds
     * @return array{count: int, last: string|null}
     */
    private function orderStatsByIds(array $orderIds): array
    {
        $row = Order::query()
            ->selectRaw('COUNT(*) AS order_count')
            ->selectRaw('MAX(created_at) AS last_order_at')
            ->whereIn('id', $orderIds)
            ->where('status', '!=', OrderStatus::Cancelled->value)
            ->first();

        return [
            'count' => (int) ($row?->order_count ?? 0),
            'last' => $row?->last_order_at === null ? null : Carbon::parse($row->last_order_at)->toIso8601String(),
        ];
    }

    /**
     * Completed purchases and their gross value. `$column` is an `orders` column, so the
     * account path (`user_id`) and the guest path (`id`) share one definition.
     *
     * @param  list<int>  $ownerIds
     * @return array{count: int, net_minor: int}
     */
    private function completedStats(string $column, array $ownerIds): array
    {
        if ($ownerIds === []) {
            return ['count' => 0, 'net_minor' => 0];
        }

        $row = Order::query()
            ->selectRaw('COUNT(*) AS completed_count')
            ->selectRaw('COALESCE(SUM(total_minor), 0) AS completed_minor')
            ->whereIn($column, $ownerIds)
            ->whereIn('status', self::COMPLETED_STATUSES)
            ->first();

        return ['count' => (int) ($row?->completed_count ?? 0), 'net_minor' => (int) ($row?->completed_minor ?? 0)];
    }

    /**
     * Money actually returned for this owner's completed orders, from the refund ledger —
     * never from an RMA status, since an approved return and an executed refund are
     * different facts.
     *
     * @param  list<int>  $ownerIds
     */
    private function refundedMinor(string $column, array $ownerIds): int
    {
        if ($ownerIds === []) {
            return 0;
        }

        return (int) Refund::query()
            ->whereIn('order_id', static function ($query) use ($column, $ownerIds): void {
                /** @var Builder $query */
                $query->select('id')
                    ->from((new Order)->getTable())
                    ->whereIn($column, $ownerIds)
                    ->whereIn('status', self::COMPLETED_STATUSES);
            })
            ->whereIn('status', self::SETTLED_REFUND_STATUSES)
            ->sum('amount_minor');
    }

    /**
     * Phase 03 — the outstanding balance derives from the authoritative money
     * facts directly: every non-cancelled order's total minus the succeeded
     * payment transactions recorded against it (never negative). The retired
     * receivable ledger is history-only; no new order depends on it.
     */
    private function outstandingMinor(string $column, int $ownerId): int
    {
        /** @var Collection<int, Order> $orders */
        $orders = Order::query()
            ->select('id', 'total_minor')
            ->where($column, $ownerId)
            ->whereNotIn('status', [OrderStatus::Cancelled->value])
            ->get();

        if ($orders->isEmpty()) {
            return 0;
        }

        /** @var Collection<int, int> $paid */
        $paid = PaymentTransaction::query()
            ->selectRaw('order_id, COALESCE(SUM(amount_minor), 0) AS paid_minor')
            ->whereIn('order_id', $orders->pluck('id'))
            ->where('status', 'succeeded')
            ->groupBy('order_id')
            ->get()
            ->mapWithKeys(static fn (object $row): array => [(int) $row->order_id => (int) $row->paid_minor]);

        return (int) $orders->sum(
            static fn (Order $order): int => max(0, (int) $order->total_minor - ($paid[(int) $order->id] ?? 0)),
        );
    }

    /**
     * The live commercial tier per account, resolved exactly as the pricing engine does
     * (Backend V5 §08) — one query instead of N {@see PricingContext} constructions.
     *
     * @param  list<int>  $customerIds
     * @return array<int, string>
     */
    private function livePricingGroups(array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }

        return CustomerPricingAssignment::query()
            ->select('user_id', 'group', 'assigned_at')
            ->whereIn('user_id', $customerIds)
            ->live()
            ->orderByDesc('assigned_at')
            ->get()
            // Exactly one live assignment per user is enforced in the action layer; newest
            // wins defensively so a data anomaly can never flip the displayed tier.
            ->unique(static fn (CustomerPricingAssignment $a): int => (int) $a->user_id)
            ->filter(static fn (CustomerPricingAssignment $a): bool => $a->group !== null)
            ->mapWithKeys(static fn (CustomerPricingAssignment $a): array => [
                (int) $a->user_id => (string) $a->group?->value,
            ])
            ->all();
    }

    /**
     * Phase 04 §4 — the effective pricing source for individually assigned
     * commercial prices: the live assignment that binds a customer-specific
     * price list (group null). Displayed as a fact only; never invented.
     *
     * @param  list<int>  $customerIds
     * @return array<int, string>
     */
    private function livePriceListCodes(array $customerIds): array
    {
        if ($customerIds === []) {
            return [];
        }

        return CustomerPricingAssignment::query()
            ->select('user_id', 'price_list_id', 'assigned_at')
            ->whereIn('user_id', $customerIds)
            ->whereNull('group')
            ->whereNotNull('price_list_id')
            ->live()
            ->orderByDesc('assigned_at')
            ->get()
            ->unique(static fn (CustomerPricingAssignment $a): int => (int) $a->user_id)
            ->mapWithKeys(static fn (CustomerPricingAssignment $a): array => [
                (int) $a->user_id => (string) ($a->priceList?->code ?? ''),
            ])
            ->filter(static fn (string $code): bool => $code !== '')
            ->all();
    }

    // ── Guest plumbing ───────────────────────────────────────────────────────

    /**
     * Guest orders joined to exactly one shipping address row each.
     *
     * `order_addresses` has no unique (order_id, kind) constraint, so the snapshot of
     * record is picked with MIN(id) through a derived table; grouping on the bare join
     * would count one order once per shipping row.
     */
    private function guestOrderQuery(): Builder
    {
        $primary = OrderAddress::query()
            ->selectRaw('MIN(id) AS id')
            ->where('kind', 'shipping')
            ->groupBy('order_id');

        return OrderAddress::query()
            ->joinSub($primary, 'primary_shipping', static function ($join): void {
                $join->on('primary_shipping.id', '=', 'order_addresses.id');
            })
            ->join('orders', 'orders.id', '=', 'order_addresses.order_id')
            ->whereNull('orders.user_id');
    }

    /**
     * Newest stored contact details per normalized phone.
     *
     * @param  list<string>  $phones
     * @return array<string, OrderAddress>
     */
    private function guestContactRows(array $phones): array
    {
        if ($phones === []) {
            return [];
        }

        return $this->guestOrderQuery()
            ->select('order_addresses.phone', 'order_addresses.recipient_name', 'order_addresses.email')
            ->whereIn('order_addresses.phone', $phones)
            ->orderByDesc('orders.created_at')
            ->get()
            ->unique(static fn (OrderAddress $row): string => self::phoneDigits((string) $row->phone))
            ->keyBy(static fn (OrderAddress $row): string => self::phoneDigits((string) $row->phone))
            ->all();
    }

    /**
     * @return list<int>
     */
    private function guestOrderIds(string $digits): array
    {
        if ($digits === '') {
            return [];
        }

        // `order_addresses.phone` stores whatever the buyer typed, and no portable SQL
        // operator strips separators, so the candidate spellings are read back and narrowed
        // in PHP. An exact digit comparison is the point: a LIKE on the digits alone would
        // also match a longer number that merely contains them, exposing a different
        // customer's orders (§6).
        $phones = $this->guestOrderQuery()
            ->distinct()
            ->pluck('order_addresses.phone')
            ->filter(static fn ($phone): bool => self::phoneDigits((string) $phone) === $digits)
            ->values()
            ->all();

        if ($phones === []) {
            return [];
        }

        return $this->guestOrderQuery()
            ->whereIn('order_addresses.phone', $phones)
            ->pluck('orders.id')
            ->map(static fn ($id): int => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    // ── Payload assembly ─────────────────────────────────────────────────────

    /**
     * @param  array<string, mixed>  $identity
     * @param  array{count: int, last: string|null}  $stats
     * @param  array{count: int, net_minor: int}  $completed
     * @param  Collection<int, Order>  $orders
     * @param  list<array<string, mixed>>  $addresses
     * @param  list<array<string, mixed>>  $conversations
     * @return array<string, mixed>
     */
    private function overviewPayload(
        array $identity,
        ?string $group,
        ?string $priceListCode,
        array $stats,
        array $completed,
        int $netMinor,
        ?int $outstandingMinor,
        Collection $orders,
        array $addresses,
        array $conversations,
    ): array {
        $orderIds = $orders->pluck('id');

        // An order can accumulate several refund attempts; the newest is its current state.
        $refundStatuses = $orderIds->isEmpty()
            ? new Collection
            : Refund::query()
                ->select('order_id', 'status')
                ->whereIn('order_id', $orderIds)
                ->orderByDesc('id')
                ->get()
                ->unique('order_id')
                ->keyBy('order_id');

        $returns = $orderIds->isEmpty()
            ? new Collection
            : ReturnRequest::query()
                ->select('id', 'order_id', 'status', 'created_at')
                ->whereIn('order_id', $orderIds)
                ->orderByDesc('created_at')
                ->limit(100)
                ->get();

        $netCompleted = (float) ($this->major($netMinor) ?? 0);

        return array_merge($identity, [
            'group' => $group ?? ($stats['count'] > 0 ? 'returning' : 'new'),
            // Phase 04 §4 — effective pricing source: null unless a live
            // individually assigned commercial price list exists.
            'priceListCode' => $priceListCode,
            'orderCount' => $stats['count'],
            'lastOrderAt' => $stats['last'],
            'orders' => $orders->map(fn (Order $o): array => [
                'id' => (string) $o->id,
                'orderNumber' => $o->order_number,
                'status' => self::backingValue($o->status),
                'paymentStatus' => self::backingValue($o->payment_status),
                'total' => (float) ($this->major((int) $o->total_minor) ?? 0),
                'createdAt' => $o->created_at?->toIso8601String(),
            ])->all(),
            'deliveredCount' => $completed['count'],
            'completedPurchaseCount' => $completed['count'],
            'netCompletedTotal' => $netCompleted,
            // Average order value is a ratio over the completed rows only; with none there
            // is no average, and the UI still shows the zero denominator rather than a mean.
            'aov' => $completed['count'] > 0 ? round($netCompleted / $completed['count'], 2) : 0.0,
            'aovDenominator' => $completed['count'],
            'outstandingMinor' => $outstandingMinor,
            'addresses' => $addresses,
            'returns' => $returns->map(static fn (ReturnRequest $r) => [
                'id' => (string) $r->id,
                'orderId' => (string) $r->order_id,
                'status' => (string) $r->status,
                'refundStatus' => isset($refundStatuses[$r->order_id])
                    ? (string) $refundStatuses[$r->order_id]->status
                    : null,
                'createdAt' => $r->created_at?->toIso8601String(),
            ])->all(),
            'conversations' => $conversations,
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $items
     */
    private function paged(Request $request, array $items): JsonResponse
    {
        $pageSize = min(
            max(1, (int) $request->input('pageSize', 50)),
            (int) config('lumex.pagination.max_per_page', 100),
        );

        $page = max(1, (int) $request->input('page', 1));

        $paginator = new LengthAwarePaginator(
            array_slice($items, ($page - 1) * $pageSize, $pageSize),
            count($items),
            $pageSize,
            $page,
            ['path' => $request->url(), 'query' => $request->query()],
        );

        return response()->json(PaginatedResource::encode($paginator));
    }

    // ── Small helpers ────────────────────────────────────────────────────────

    private static function phoneDigits(?string $phone): string
    {
        return (string) preg_replace('/\D+/', '', (string) $phone);
    }

    private static function clean(mixed $value, bool $lower = false): ?string
    {
        $trimmed = trim((string) $value);

        if ($trimmed === '') {
            return null;
        }

        return $lower ? mb_strtolower($trimmed) : $trimmed;
    }

    private static function backingValue(mixed $value): string
    {
        if ($value instanceof UnitEnum) {
            return property_exists($value, 'value') ? (string) $value->value : $value->name;
        }

        return (string) $value;
    }

    private static function matches(string $term, string $name, ?string $email, string $phone, string $digits): bool
    {
        $needle = mb_strtolower($term);
        $termDigits = self::phoneDigits($term);

        return ($termDigits !== '' && $termDigits === $digits)
            || str_contains(mb_strtolower($name), $needle)
            || ($email !== null && str_contains(mb_strtolower($email), $needle))
            || str_contains(mb_strtolower($phone), $needle);
    }
}
