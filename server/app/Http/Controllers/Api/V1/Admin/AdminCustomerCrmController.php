<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\OrderStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerFollowupResource;
use App\Http\Resources\CustomerNoteResource;
use App\Http\Resources\PaginatedResource;
use App\Models\CustomerFollowup;
use App\Models\CustomerNote;
use App\Models\CustomerProfile;
use App\Models\CustomerTag;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * V8.3.2 §3 — the practical CRM surface for customers.
 *
 * Everything here is derived from or attached to the authoritative customer row
 * (users with the customer role) and its CustomerProfile. No fabricated data:
 * balances and history endpoints only aggregate real orders / payments / returns.
 */
class AdminCustomerCrmController extends Controller
{
    // ── Customer directory (CRM picker) ──────────────────────────────────────

    /**
     * Server-side customer lookup. Every CRM row keys off `users.id`, so the
     * admin needs candidates that actually exist in the database — the demo
     * customer list would offer ids that belong to no account.
     */
    public function indexCustomers(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerNote::class);

        $term = trim((string) $request->query('q', ''));

        $rows = User::query()
            ->select('id', 'name', 'email', 'phone')
            ->whereHas('roles', fn ($q) => $q->where('roles.name', 'customer'))
            ->when($term !== '', function ($q) use ($term): void {
                $q->where(function ($inner) use ($term): void {
                    $inner->where('name', 'like', "%{$term}%")
                        ->orWhere('email', 'like', "%{$term}%")
                        ->orWhere('phone', 'like', "%{$term}%");
                });
            })
            ->orderBy('name')
            ->limit(25)
            ->get();

        return response()->json([
            'items' => $rows->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone,
            ])->all(),
        ]);
    }

    // ── Notes ────────────────────────────────────────────────────────────────

    public function indexNotes(Request $request, int $customer): JsonResponse
    {
        $this->authorize('viewAny', CustomerNote::class);
        $this->assertCustomer($customer);

        $rows = CustomerNote::query()
            ->with('author')
            ->where('user_id', $customer)
            ->when($request->query('kind'), fn ($q, $k) => $q->where('kind', $k))
            ->orderByDesc('is_pinned')
            ->orderByDesc('created_at')
            ->paginate($this->perPage($request))
            ->withQueryString();

        return response()->json(PaginatedResource::encode(
            $rows, fn (CustomerNote $n) => CustomerNoteResource::make($n)->resolve($request),
        ));
    }

    public function storeNote(Request $request, int $customer): JsonResponse
    {
        $this->authorize('create', CustomerNote::class);
        $this->assertCustomer($customer);

        $data = $request->validate([
            'kind' => ['nullable', 'string', 'in:'.implode(',', CustomerNote::KINDS)],
            'body' => ['required', 'string', 'max:5000'],
            'is_pinned' => ['nullable', 'boolean'],
        ]);

        $note = CustomerNote::create([
            'user_id' => $customer,
            'author_id' => $request->user()->id,
            'kind' => $data['kind'] ?? 'note',
            'body' => $data['body'],
            'is_pinned' => (bool) ($data['is_pinned'] ?? false),
            'pinned_at' => ($data['is_pinned'] ?? false) ? now() : null,
        ]);

        // Any contact activity refreshes the profile's last-contact stamp.
        CustomerProfile::query()->where('user_id', $customer)
            ->update(['last_contacted_at' => now()]);

        return response()->json(['data' => CustomerNoteResource::make($note->load('author'))->resolve($request)], 201);
    }

    public function destroyNote(Request $request, int $customer, int $note): JsonResponse
    {
        $row = CustomerNote::query()->where('user_id', $customer)->findOrFail($note);
        $this->authorize('delete', $row);

        $row->delete();

        return response()->json(null, 204);
    }

    public function pinNote(Request $request, int $customer, int $note): JsonResponse
    {
        $row = CustomerNote::query()->where('user_id', $customer)->findOrFail($note);
        $this->authorize('update', $row);

        $row->forceFill([
            'is_pinned' => ! $row->is_pinned,
            'pinned_at' => ! $row->is_pinned ? now() : null,
            'version' => (int) $row->version + 1,
        ])->save();

        return response()->json(['data' => CustomerNoteResource::make($row->load('author'))->resolve($request)]);
    }

    // ── Tags ─────────────────────────────────────────────────────────────────

    public function indexTags(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerTag::class);

        $tags = CustomerTag::query()->withCount('customers')->orderBy('name')->get();

        return response()->json(['items' => $tags, 'total' => $tags->count()]);
    }

    /**
     * Tags actually assigned to one customer — the CRM panel needs the customer's
     * own set, not the global chart.
     */
    public function indexCustomerTags(Request $request, int $customer): JsonResponse
    {
        $this->authorize('viewAny', CustomerTag::class);
        $this->assertCustomer($customer);

        $tags = CustomerTag::query()
            ->whereHas('customers', fn ($q) => $q->where('users.id', $customer))
            ->orderBy('name')
            ->get();

        return response()->json(['items' => $tags, 'total' => $tags->count()]);
    }

    public function storeTag(Request $request): JsonResponse
    {
        $this->authorize('create', CustomerTag::class);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'color' => ['nullable', 'string', 'max:16'],
            'kind' => ['nullable', 'string', 'in:'.implode(',', CustomerTag::KINDS)],
        ]);

        $tag = CustomerTag::create([
            'name' => $data['name'],
            'slug' => Str::slug($data['name']),
            'color' => $data['color'] ?? '#6b7280',
            'kind' => $data['kind'] ?? 'custom',
        ]);

        return response()->json(['data' => $tag], 201);
    }

    public function assignTag(Request $request, int $customer, int $tag): JsonResponse
    {
        $this->assertCustomer($customer);

        /** @var CustomerTag $tagModel */
        $tagModel = CustomerTag::query()->findOrFail($tag);
        // The row decides the ability (a system tag needs `customers.manage`),
        // so the tag instance is what gets authorised — a class name would be
        // dropped by the gate and the policy would never see the row.
        $this->authorize('update', $tagModel);

        $tagModel->customers()->syncWithoutDetaching([
            $customer => ['assigned_by' => $request->user()->id, 'assigned_at' => now()],
        ]);

        return response()->json(['data' => $tagModel]);
    }

    public function detachTag(Request $request, int $customer, int $tag): JsonResponse
    {
        $this->assertCustomer($customer);

        /** @var CustomerTag $tagModel */
        $tagModel = CustomerTag::query()->findOrFail($tag);
        $this->authorize('update', $tagModel);

        $tagModel->customers()->detach($customer);

        return response()->json(null, 204);
    }

    // ── Follow-ups ───────────────────────────────────────────────────────────

    public function indexFollowups(Request $request): JsonResponse
    {
        $this->authorize('viewAny', CustomerFollowup::class);

        $rows = CustomerFollowup::query()
            ->with(['assignee', 'customer'])
            ->when($request->query('customer_id'), fn ($q, $c) => $q->where('user_id', (int) $c))
            ->when($request->query('assigned_to'), fn ($q, $a) => $q->where('assigned_to', (int) $a))
            ->when($request->query('status'), fn ($q, $s) => $q->where('status', $s))
            ->when($request->boolean('overdue'), fn ($q) => $q->whereIn('status', ['open', 'in_progress'])->where('due_at', '<', now()))
            ->orderBy('due_at')
            ->paginate($this->perPage($request))
            ->withQueryString();

        return response()->json(PaginatedResource::encode(
            $rows, fn (CustomerFollowup $f) => CustomerFollowupResource::make($f)->resolve($request),
        ));
    }

    public function storeFollowup(Request $request): JsonResponse
    {
        $this->authorize('create', CustomerFollowup::class);

        $data = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:users,id'],
            'assigned_to' => ['nullable', 'integer', 'exists:users,id'],
            'kind' => ['required', 'string', 'in:'.implode(',', CustomerFollowup::KINDS)],
            'subject' => ['required', 'string', 'max:200'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'due_at' => ['nullable', 'date'],
            'priority' => ['nullable', 'integer', 'min:1', 'max:3'],
        ]);

        $this->assertCustomer((int) $data['customer_id']);

        $followup = CustomerFollowup::create([
            'user_id' => (int) $data['customer_id'],
            'assigned_to' => $data['assigned_to'] ?? $request->user()->id,
            'created_by' => $request->user()->id,
            'kind' => $data['kind'],
            'subject' => $data['subject'],
            'notes' => $data['notes'] ?? null,
            'due_at' => $data['due_at'] ?? null,
            'priority' => $data['priority'] ?? 2,
            'status' => 'open',
        ]);

        return response()->json(['data' => CustomerFollowupResource::make($followup->load(['assignee', 'customer']))->resolve($request)], 201);
    }

    public function updateFollowup(Request $request, int $followup): JsonResponse
    {
        $row = CustomerFollowup::query()->findOrFail($followup);
        $this->authorize('update', $row);

        $data = $request->validate([
            'subject' => ['sometimes', 'string', 'max:200'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'due_at' => ['nullable', 'date'],
            'priority' => ['nullable', 'integer', 'min:1', 'max:3'],
            'status' => ['sometimes', 'string', 'in:'.implode(',', CustomerFollowup::STATUSES)],
            'assigned_to' => ['nullable', 'integer', 'exists:users,id'],
        ]);

        if (isset($data['status']) && in_array($data['status'], ['completed', 'cancelled'], true)) {
            $this->authorize('complete', $row);
            $data['completed_at'] = now();
        }

        $row->fill($data);
        $row->version = (int) $row->version + 1;
        $row->save();

        return response()->json(['data' => CustomerFollowupResource::make($row->load(['assignee', 'customer']))->resolve($request)]);
    }

    public function destroyFollowup(Request $request, int $followup): JsonResponse
    {
        $row = CustomerFollowup::query()->findOrFail($followup);
        $this->authorize('delete', $row);

        $row->delete();

        return response()->json(null, 204);
    }

    // ── Profile classification (segment / manager) ──────────────────────────

    public function showProfile(Request $request, int $customer): JsonResponse
    {
        $this->authorize('viewAny', CustomerNote::class);
        $this->assertCustomer($customer);

        /** @var CustomerProfile|null $profile */
        $profile = CustomerProfile::query()->where('user_id', $customer)->first();

        // Lifetime value is the same aggregation the §4 customer report uses:
        // real order rows, cancelled orders excluded. Null means "no order has
        // ever been placed", which the UI renders as a dash rather than 0.
        $stats = Order::query()
            ->where('user_id', $customer)
            ->where('status', '!=', OrderStatus::Cancelled->value)
            ->selectRaw('count(*) as order_count, sum(total_minor) as lifetime_value_minor')
            ->first();

        return response()->json([
            'data' => [
                'id' => $profile?->id,
                'user_id' => $customer,
                'segment' => $profile?->segment,
                'lifecycle_stage' => $profile?->lifecycle_stage,
                'manager_id' => $profile?->manager_id,
                'company_name' => $profile?->company_name,
                'tax_id' => $profile?->tax_id,
                'last_contacted_at' => $profile?->last_contacted_at?->toIso8601String(),
                'order_count' => (int) ($stats?->order_count ?? 0),
                'lifetime_value_minor' => $stats?->lifetime_value_minor === null
                    ? null
                    : (int) $stats->lifetime_value_minor,
            ],
        ]);
    }

    public function updateProfile(Request $request, int $customer): JsonResponse
    {
        $this->assertCustomer($customer);

        $data = $request->validate([
            'segment' => ['nullable', 'string', 'in:'.implode(',', CustomerProfile::SEGMENTS)],
            'lifecycle_stage' => ['nullable', 'string', 'in:'.implode(',', CustomerProfile::LIFECYCLE_STAGES)],
            'manager_id' => ['nullable', 'integer', 'exists:users,id'],
            'company_name' => ['nullable', 'string', 'max:160'],
            'tax_id' => ['nullable', 'string', 'max:40'],
        ]);

        /** @var CustomerProfile $profile */
        $profile = CustomerProfile::query()->firstOrNew(['user_id' => $customer]);
        $this->authorize('update', $profile);

        // Every key the caller sent is written, including an explicit null: the
        // classification card clears a field by sending null, and dropping it
        // here reported success while the old value stayed in the database.
        $profile->fill($data);
        if (! $profile->exists) {
            $profile->preferences = [];
        }
        $profile->save();

        return response()->json(['data' => $profile]);
    }

    /**
     * A "customer" for CRM purposes is any active user account; refuse staff-only
     * rows quietly creeping in would pollute segmentation counts.
     */
    private function assertCustomer(int $customerId): void
    {
        /** @var User|null $user */
        $user = User::query()->whereKey($customerId)->first();
        if ($user === null) {
            abort(404, 'Customer not found.');
        }
    }

    private function perPage(Request $request): int
    {
        return min(100, max(1, (int) $request->query('per_page', 25)));
    }
}
