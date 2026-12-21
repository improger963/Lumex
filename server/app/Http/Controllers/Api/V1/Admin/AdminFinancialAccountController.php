<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\AuditEvent;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\FinancialAccountRequest;
use App\Http\Resources\FinancialAccountResource;
use App\Models\FinancialAccount;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Settlement-account administration (Backend V8 §22 / §61). Cash tills, bank
 * accounts and provider-clearing ledgers. Balances are never edited here — they are
 * derived from posted journal lines (§22). DELETE deactivates rather than drops when
 * the account carries history, preserving FK integrity; confidential bank material
 * is only ever projected to `finance`-capable viewers (§25).
 */
final class AdminFinancialAccountController extends Controller
{
    /** GET /admin/finance/financial-accounts */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialAccount::class);

        $query = FinancialAccount::query();
        if (($kind = $request->input('kind')) !== null && $kind !== '') {
            $query->where('kind', $kind);
        }
        if ($request->filled('active')) {
            $query->where('is_active', filter_var($request->input('active'), FILTER_VALIDATE_BOOLEAN));
        }
        $query->orderBy('code');

        $items = $query->get();

        return response()->json([
            'items' => $items->map(fn (FinancialAccount $a) => FinancialAccountResource::make($a, viewer: $request->user())->resolve($request))->all(),
        ]);
    }

    /** GET /admin/finance/financial-accounts/{financialAccount} */
    public function show(Request $request, FinancialAccount $financialAccount): JsonResponse
    {
        $this->authorize('view', $financialAccount);

        return response()->json(FinancialAccountResource::make($financialAccount, viewer: $request->user())->resolve($request));
    }

    /** POST /admin/finance/financial-accounts */
    public function store(FinancialAccountRequest $request): JsonResponse
    {
        $this->authorize('create', FinancialAccount::class);
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validated();

        $account = FinancialAccount::create([
            'code' => $data['code'],
            'name_en' => ['en' => $data['nameEn']],
            'name_hy' => ['hy' => $data['nameHy'] ?? $data['nameEn']],
            'name_ru' => ['ru' => $data['nameRu'] ?? $data['nameEn']],
            'kind' => $data['kind'],
            'currency' => $data['currency'] ?? config('lumex.pricing.currency', 'AMD'),
            'ledger_account_id' => isset($data['ledgerAccountId']) ? (int) $data['ledgerAccountId'] : null,
            'provider' => $data['provider'] ?? null,
            'bank_reference' => $data['bankReference'] ?? null,
            'account_holder' => $data['accountHolder'] ?? null,
            'warehouse_id' => isset($data['warehouseId']) ? (int) $data['warehouseId'] : null,
            'is_active' => (bool) ($data['isActive'] ?? true),
            'created_by' => $actor->id,
            'updated_by' => $actor->id,
            'version' => 1,
        ]);

        $this->audit(AuditEvent::FinancialAccountCreated, $account, $actor);

        return response()->json(FinancialAccountResource::make($account, viewer: $actor)->resolve($request), 201);
    }

    /** PATCH /admin/finance/financial-accounts/{financialAccount} */
    public function update(FinancialAccountRequest $request, FinancialAccount $financialAccount): JsonResponse
    {
        $this->authorize('update', $financialAccount);
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validated();

        if (($ev = $data['expectedVersion'] ?? null) !== null && (int) $ev !== (int) $financialAccount->version) {
            throw new ApiException(409, 'VERSION_CONFLICT', 'The account changed since it was loaded.', [
                'expected' => (int) $ev, 'actual' => (int) $financialAccount->version,
            ]);
        }

        $patch = ['updated_by' => $actor->id, 'version' => (int) $financialAccount->version + 1];
        if (isset($data['nameEn'])) {
            $patch['name_en'] = ['en' => $data['nameEn']];
        }
        if (array_key_exists('nameHy', $data)) {
            $patch['name_hy'] = ['hy' => $data['nameHy'] ?? $data['nameEn'] ?? $financialAccount->name_en['en'] ?? $financialAccount->code];
        }
        if (array_key_exists('nameRu', $data)) {
            $patch['name_ru'] = ['ru' => $data['nameRu'] ?? $data['nameEn'] ?? $financialAccount->name_en['en'] ?? $financialAccount->code];
        }
        $map = [
            'kind' => 'kind',
            'currency' => 'currency',
            'provider' => 'provider',
            'warehouseId' => 'warehouse_id',
            'ledgerAccountId' => 'ledger_account_id',
            'bankReference' => 'bank_reference',
            'accountHolder' => 'account_holder',
        ];
        foreach ($map as $field => $column) {
            if (array_key_exists($field, $data)) {
                $patch[$column] = $data[$field] ?? null;
            }
        }
        if (array_key_exists('isActive', $data)) {
            $patch['is_active'] = (bool) $data['isActive'];
        }

        $financialAccount->update($patch);
        $this->audit(AuditEvent::FinancialAccountUpdated, $financialAccount, $actor);

        return response()->json(FinancialAccountResource::make($financialAccount, viewer: $actor)->resolve($request));
    }

    /**
     * DELETE /admin/finance/financial-accounts/{financialAccount} — hard delete only
     * while unused; otherwise deactivate so posted history keeps its FK valid (§22).
     */
    public function destroy(Request $request, FinancialAccount $financialAccount): JsonResponse
    {
        $this->authorize('delete', $financialAccount);
        /** @var User $actor */
        $actor = $request->user();

        // Every relation that holds a restrict FK has to be consulted: journal
        // lines, treasury movements, internal transfers (both legs) and supplier
        // settlements. Checking only the journal lines let a movement-only
        // account reach MySQL and fail with a 500 instead of deactivating.
        if ($financialAccount->journalLines()->exists()
            || $financialAccount->movements()->exists()
            || $financialAccount->outgoingTransfers()->exists()
            || $financialAccount->incomingTransfers()->exists()
            || $financialAccount->supplierPayments()->exists()) {
            $financialAccount->update(['is_active' => false, 'updated_by' => $actor->id, 'version' => (int) $financialAccount->version + 1]);
            $this->audit(AuditEvent::FinancialAccountDeactivated, $financialAccount, $actor);

            return response()->json(['deactivated' => true, 'reason' => 'has_posted_history']);
        }

        try {
            $financialAccount->delete();
        } catch (QueryException) {
            // A restrict FK appeared that the guard above does not model yet:
            // refuse with a conflict instead of surfacing a 500 to the operator.
            throw new ApiException(409, 'ACCOUNT_IN_USE', 'This settlement account has history and cannot be deleted.');
        }

        return response()->json(null, 204);
    }

    private function audit(AuditEvent $event, FinancialAccount $account, User $actor): void
    {
        event(new FinanceEvent(
            audit: $event,
            broadcastType: 'finance.financial_account.changed',
            entityIds: [(string) $account->id],
            actor: $actor,
            targetType: 'financial_account',
            targetId: (string) $account->id,
            hint: ['code' => $account->code, 'kind' => $account->kind],
            auditMeta: ['code' => $account->code, 'kind' => $account->kind],
        ));
    }
}
