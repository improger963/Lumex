<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\FinancialCategoryResource;
use App\Http\Resources\FinancialMovementResource;
use App\Http\Resources\FinancialTransferResource;
use App\Http\Resources\PaginatedResource;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialMovement;
use App\Models\FinancialTransfer;
use App\Services\Finance\Integration\TreasuryLedger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * V8.3 §2 — Admin treasury: income / expense movements, internal transfers,
 * and category management. Every write goes through TreasuryLedger so a single
 * posting rule owns the double-entry effect. Read surface powers the admin
 * finance-overview pages.
 */
class AdminTreasuryController extends Controller
{
    public function __construct(private readonly TreasuryLedger $treasury) {}

    // ── Movements ────────────────────────────────────────────────────────────────

    public function indexMovements(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialMovement::class);

        $rows = FinancialMovement::query()
            ->with(['category', 'account'])
            ->when($request->query('direction'), fn ($q, $d) => $q->where('direction', $d))
            ->when($request->query('category_id'), fn ($q, $c) => $q->where('category_id', $c))
            ->when($request->query('account_id'), fn ($q, $a) => $q->where('financial_account_id', $a))
            ->when($request->query('status'), fn ($q, $s) => $q->where('status', $s))
            ->when($request->query('from'), fn ($q, $f) => $q->whereDate('occurred_at', '>=', $f))
            ->when($request->query('to'), fn ($q, $t) => $q->whereDate('occurred_at', '<=', $t))
            ->orderByDesc('occurred_at')
            ->orderByDesc('id')
            ->paginate($this->perPage($request))
            ->withQueryString();

        return response()->json(PaginatedResource::encode(
            $rows,
            fn (FinancialMovement $m) => FinancialMovementResource::make($m)->resolve($request),
        ));
    }

    public function storeMovement(Request $request): JsonResponse
    {
        $this->authorize('create', FinancialMovement::class);

        $data = $request->validate([
            'direction' => ['required', 'in:income,expense'],
            'category_id' => ['required', 'integer', 'exists:financial_categories,id'],
            'financial_account_id' => ['required', 'integer', 'exists:financial_accounts,id'],
            'amount_minor' => ['required', 'integer', 'min:1'],
            'currency' => ['nullable', 'string', 'size:3'],
            'occurred_at' => ['required', 'date_format:Y-m-d'],
            'counterparty' => ['nullable', 'string', 'max:180'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'idempotency_key' => ['nullable', 'string', 'max:255'],
        ]);

        $category = FinancialCategory::findOrFail((int) $data['category_id']);
        $account = FinancialAccount::findOrFail((int) $data['financial_account_id']);

        $movement = $this->treasury->recordMovement(
            account: $account,
            category: $category,
            direction: $data['direction'],
            amountMinor: (int) $data['amount_minor'],
            occurredAt: $data['occurred_at'],
            actor: $request->user(),
            data: $data,
        );

        $movement->load(['category', 'account']);

        return (new FinancialMovementResource($movement))->response()->setStatusCode(201);
    }

    public function showMovement(Request $request, FinancialMovement $movement): FinancialMovementResource
    {
        $this->authorize('view', $movement);
        $movement->load(['category', 'account']);

        return new FinancialMovementResource($movement);
    }

    public function voidMovement(Request $request, FinancialMovement $movement): FinancialMovementResource
    {
        $this->authorize('void', $movement);
        $data = $request->validate(['reason' => ['required', 'string', 'max:500']]);
        $row = $this->treasury->voidMovement($movement, $request->user(), $data['reason']);
        $row->load(['category', 'account']);

        return new FinancialMovementResource($row);
    }

    // ── Transfers ────────────────────────────────────────────────────────────────

    public function indexTransfers(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialTransfer::class);

        $rows = FinancialTransfer::query()
            ->with(['fromAccount', 'toAccount'])
            ->when($request->query('status'), fn ($q, $s) => $q->where('status', $s))
            ->when($request->query('account_id'), function ($q, $a) {
                $q->where(fn ($w) => $w->where('from_account_id', $a)->orWhere('to_account_id', $a));
            })
            ->when($request->query('from'), fn ($q, $f) => $q->whereDate('occurred_at', '>=', $f))
            ->when($request->query('to'), fn ($q, $t) => $q->whereDate('occurred_at', '<=', $t))
            ->orderByDesc('occurred_at')
            ->orderByDesc('id')
            ->paginate($this->perPage($request))
            ->withQueryString();

        return response()->json(PaginatedResource::encode(
            $rows,
            fn (FinancialTransfer $t) => FinancialTransferResource::make($t)->resolve($request),
        ));
    }

    public function storeTransfer(Request $request): JsonResponse
    {
        $this->authorize('create', FinancialTransfer::class);

        $data = $request->validate([
            'from_account_id' => ['required', 'integer', 'exists:financial_accounts,id'],
            'to_account_id' => ['required', 'integer', 'different:from_account_id', 'exists:financial_accounts,id'],
            'amount_minor' => ['required', 'integer', 'min:1'],
            'currency' => ['nullable', 'string', 'size:3'],
            'occurred_at' => ['required', 'date_format:Y-m-d'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'idempotency_key' => ['nullable', 'string', 'max:255'],
            'auto_post' => ['nullable', 'boolean'],
        ]);

        $transfer = DB::transaction(function () use ($data, $request): FinancialTransfer {
            return FinancialTransfer::create([
                'transfer_number' => 'TRF-'.now()->format('Ymd').'-'.str_pad((string) (FinancialTransfer::query()->count() + 1), 5, '0', STR_PAD_LEFT),
                'from_account_id' => (int) $data['from_account_id'],
                'to_account_id' => (int) $data['to_account_id'],
                'amount_minor' => (int) $data['amount_minor'],
                'currency' => $data['currency'] ?? 'AMD',
                'occurred_at' => $data['occurred_at'],
                'notes' => $data['notes'] ?? null,
                'status' => 'pending',
                'created_by' => $request->user()->id,
                'idempotency_key' => $data['idempotency_key'] ?? (string) Str::uuid(),
            ]);
        });

        if (! empty($data['auto_post'])) {
            $transfer = $this->treasury->postTransfer($transfer, $request->user());
        }

        $transfer->load(['fromAccount', 'toAccount']);

        return (new FinancialTransferResource($transfer))->response()->setStatusCode(201);
    }

    public function postTransfer(Request $request, FinancialTransfer $transfer): FinancialTransferResource
    {
        $this->authorize('post', $transfer);
        $row = $this->treasury->postTransfer($transfer, $request->user());
        $row->load(['fromAccount', 'toAccount']);

        return new FinancialTransferResource($row);
    }

    public function cancelTransfer(Request $request, FinancialTransfer $transfer): FinancialTransferResource
    {
        $this->authorize('cancel', $transfer);
        $transfer->update(['status' => 'cancelled', 'version' => $transfer->version + 1]);
        $transfer->load(['fromAccount', 'toAccount']);

        return new FinancialTransferResource($transfer);
    }

    // ── Categories ───────────────────────────────────────────────────────────────

    public function indexCategories(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialCategory::class);

        $rows = FinancialCategory::query()
            ->when($request->query('kind'), fn ($q, $k) => $q->where('kind', $k))
            ->when(! $request->boolean('include_inactive'), fn ($q) => $q->where('is_active', true))
            ->orderBy('kind')
            ->orderBy('sort_order')
            ->orderBy('name_en')
            ->get();

        return response()->json([
            'items' => FinancialCategoryResource::collection($rows)->resolve($request),
            'total' => $rows->count(),
        ]);
    }

    public function storeCategory(Request $request): JsonResponse
    {
        $this->authorize('create', FinancialCategory::class);

        $data = $request->validate([
            'code' => ['required', 'string', 'max:40', 'unique:financial_categories,code'],
            'kind' => ['required', 'in:income,expense'],
            'name_en' => ['required', 'string', 'max:120'],
            'name_hy' => ['nullable', 'string', 'max:120'],
            'name_ru' => ['nullable', 'string', 'max:120'],
            'ledger_account_id' => ['nullable', 'integer', 'exists:chart_of_accounts,id'],
            'sort_order' => ['nullable', 'integer', 'min:0', 'max:9999'],
        ]);

        $row = FinancialCategory::create($data + [
            'is_active' => true,
            'is_system' => false,
            'sort_order' => (int) ($data['sort_order'] ?? 0),
        ]);

        return (new FinancialCategoryResource($row))->response()->setStatusCode(201);
    }

    public function updateCategory(Request $request, FinancialCategory $category): FinancialCategoryResource
    {
        $this->authorize('update', $category);

        $data = $request->validate([
            'name_en' => ['sometimes', 'string', 'max:120'],
            'name_hy' => ['nullable', 'string', 'max:120'],
            'name_ru' => ['nullable', 'string', 'max:120'],
            'ledger_account_id' => ['nullable', 'integer', 'exists:chart_of_accounts,id'],
            'is_active' => ['sometimes', 'boolean'],
            'sort_order' => ['nullable', 'integer', 'min:0', 'max:9999'],
        ]);

        if ($category->is_system && array_key_exists('code', $data)) {
            unset($data['code']); // system categories keep their code stable.
        }

        $category->update($data + ['version' => $category->version + 1]);

        return new FinancialCategoryResource($category->fresh());
    }

    /**
     * GET /admin/finance/treasury/balances
     *
     * Treasury position per settlement account, derived from the recorded
     * treasury rows only: income adds, expense subtracts, a POSTED transfer moves
     * money out of one account and into the other. Pending transfers never move
     * anything, and the sum is an operational index — the authoritative balance
     * stays in the posted journal (V8.2 §05 convention). Nothing is estimated.
     */
    public function balances(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialMovement::class);

        $accounts = FinancialAccount::query()
            ->where('is_active', true)
            ->orderBy('code')
            ->get();

        $income = FinancialMovement::query()
            ->where('status', 'recorded')
            ->where('direction', 'income')
            ->groupBy('financial_account_id')
            ->selectRaw('financial_account_id, coalesce(sum(amount_minor), 0) as total_minor')
            ->pluck('total_minor', 'financial_account_id');

        $expense = FinancialMovement::query()
            ->where('status', 'recorded')
            ->where('direction', 'expense')
            ->groupBy('financial_account_id')
            ->selectRaw('financial_account_id, coalesce(sum(amount_minor), 0) as total_minor')
            ->pluck('total_minor', 'financial_account_id');

        $out = FinancialTransfer::query()
            ->where('status', 'posted')
            ->groupBy('from_account_id')
            ->selectRaw('from_account_id as id, coalesce(sum(amount_minor), 0) as total_minor')
            ->pluck('total_minor', 'id');

        $in = FinancialTransfer::query()
            ->where('status', 'posted')
            ->groupBy('to_account_id')
            ->selectRaw('to_account_id as id, coalesce(sum(amount_minor), 0) as total_minor')
            ->pluck('total_minor', 'id');

        $items = $accounts->map(function (FinancialAccount $a) use ($income, $expense, $in, $out): array {
            $plus = (int) $income->get($a->id, 0) + (int) $in->get($a->id, 0);
            $minus = (int) $expense->get($a->id, 0) + (int) $out->get($a->id, 0);

            return [
                'accountId' => (string) $a->id,
                'code' => $a->code,
                'kind' => $a->kind,
                'currency' => $a->currency,
                'incomeMinor' => (int) $income->get($a->id, 0),
                'expenseMinor' => (int) $expense->get($a->id, 0),
                'transferInMinor' => (int) $in->get($a->id, 0),
                'transferOutMinor' => (int) $out->get($a->id, 0),
                'positionMinor' => $plus - $minus,
            ];
        })->values();

        return response()->json([
            'items' => $items,
            'note' => 'Treasury index over recorded movements and posted transfers; the journal remains authoritative.',
        ]);
    }

    private function perPage(Request $request): int
    {
        return min(200, max(1, (int) $request->query('per_page', 25)));
    }
}
