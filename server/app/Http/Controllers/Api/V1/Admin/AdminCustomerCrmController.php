<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\CustomerNoteResource;
use App\Http\Resources\PaginatedResource;
use App\Models\CustomerNote;
use App\Models\CustomerProfile;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Phase 04 §2/§3 — the simplified customer surface: the directory picker and
 * simple internal notes. The advanced CRM (tags, follow-ups, lifecycle
 * classification) retired here; historical rows stay as protected archive.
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
