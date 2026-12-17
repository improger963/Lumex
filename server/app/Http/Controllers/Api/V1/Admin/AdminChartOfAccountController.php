<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\AccountClass;
use App\Enums\AuditEvent;
use App\Enums\PostingDirection;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\ChartOfAccountRequest;
use App\Http\Resources\ChartOfAccountResource;
use App\Models\ChartOfAccount;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Chart-of-accounts administration (Backend V8 §08 / §61). Admin-only via the
 * `finance` capability, deny-by-default. The chart is the spine of every posting,
 * so structural changes are audited (§66) and system-mapped nodes are protected:
 * they may be relabeled/remapped but never deleted, and any node still referenced
 * by a journal line is blocked from deletion by the restrict FK (§08).
 */
final class AdminChartOfAccountController extends Controller
{
    /** GET /admin/finance/accounts — flat, code-ordered; clients build the tree. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', ChartOfAccount::class);

        $query = ChartOfAccount::query();
        if (($class = $request->input('accountClass')) !== null && $class !== '') {
            $query->where('account_class', $class);
        }
        if ($request->filled('active')) {
            $query->where('is_active', filter_var($request->input('active'), FILTER_VALIDATE_BOOLEAN));
        }
        if ($request->filled('postable')) {
            $query->where('is_postable', filter_var($request->input('postable'), FILTER_VALIDATE_BOOLEAN));
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(fn ($w) => $w->where('code', 'like', $like));
        }
        $query->orderBy('code');

        $items = $query->get();

        return response()->json([
            'items' => $items->map(fn (ChartOfAccount $a) => ChartOfAccountResource::make($a)->resolve($request))->all(),
        ]);
    }

    /** GET /admin/finance/accounts/{account} */
    public function show(Request $request, ChartOfAccount $account): JsonResponse
    {
        $this->authorize('view', $account);
        $account->load('children');

        return response()->json(ChartOfAccountResource::make($account, detail: true)->resolve($request));
    }

    /** POST /admin/finance/accounts */
    public function store(ChartOfAccountRequest $request): JsonResponse
    {
        $this->authorize('create', ChartOfAccount::class);
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validated();

        $class = AccountClass::from((string) $data['accountClass']);
        $account = ChartOfAccount::create([
            'code' => $data['code'],
            'name_en' => ['en' => $data['nameEn']],
            'name_hy' => ['hy' => $data['nameHy'] ?? $data['nameEn']],
            'name_ru' => ['ru' => $data['nameRu'] ?? $data['nameEn']],
            'account_class' => $class,
            'account_type' => $data['accountType'] ?? null,
            'normal_balance' => isset($data['normalBalance']) && $data['normalBalance'] !== null
                ? PostingDirection::from((string) $data['normalBalance'])
                : $class->normalBalance(),
            'parent_id' => isset($data['parentId']) ? (int) $data['parentId'] : null,
            'currency' => $data['currency'] ?? null,
            'is_postable' => (bool) ($data['isPostable'] ?? true),
            'is_active' => (bool) ($data['isActive'] ?? true),
            'is_system' => false,
            'opening_balance_minor' => (int) ($data['openingBalanceMinor'] ?? 0),
            'created_by' => $actor->id,
            'updated_by' => $actor->id,
            'version' => 1,
        ]);

        $this->audit(AuditEvent::ChartOfAccountCreated, $account, $actor, ['code' => $account->code]);

        return response()->json(ChartOfAccountResource::make($account, detail: true)->resolve($request), 201);
    }

    /** PATCH /admin/finance/accounts/{account} */
    public function update(ChartOfAccountRequest $request, ChartOfAccount $account): JsonResponse
    {
        $this->authorize('update', $account);
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validated();

        if (($ev = $data['expectedVersion'] ?? null) !== null && (int) $ev !== (int) $account->version) {
            throw new ApiException(409, 'VERSION_CONFLICT', 'The account changed since it was loaded.', [
                'expected' => (int) $ev, 'actual' => (int) $account->version,
            ]);
        }

        $patch = ['updated_by' => $actor->id, 'version' => (int) $account->version + 1];
        if (isset($data['nameEn'])) {
            $patch['name_en'] = ['en' => $data['nameEn']];
        }
        if (array_key_exists('nameHy', $data)) {
            $patch['name_hy'] = ['hy' => $data['nameHy'] ?? ($data['nameEn'] ?? $account->name_en['en'] ?? $account->code)];
        }
        if (array_key_exists('nameRu', $data)) {
            $patch['name_ru'] = ['ru' => $data['nameRu'] ?? ($data['nameEn'] ?? $account->name_en['en'] ?? $account->code)];
        }
        if (isset($data['accountType']) || array_key_exists('accountType', $data)) {
            $patch['account_type'] = $data['accountType'] ?? null;
        }
        if (isset($data['normalBalance'])) {
            $patch['normal_balance'] = PostingDirection::from((string) $data['normalBalance']);
        }
        if (array_key_exists('parentId', $data)) {
            $parent = $data['parentId'] !== null ? (int) $data['parentId'] : null;
            if ($parent === (int) $account->id) {
                throw new ApiException(422, 'ACCOUNT_PARENT_SELF', 'An account cannot be its own parent.');
            }
            $patch['parent_id'] = $parent;
        }
        if (array_key_exists('currency', $data)) {
            $patch['currency'] = $data['currency'] ?? null;
        }
        if (array_key_exists('isPostable', $data)) {
            $patch['is_postable'] = (bool) $data['isPostable'];
        }
        if (array_key_exists('isActive', $data)) {
            $patch['is_active'] = (bool) $data['isActive'];
        }
        if (array_key_exists('openingBalanceMinor', $data)) {
            $patch['opening_balance_minor'] = (int) $data['openingBalanceMinor'];
        }

        $account->update($patch);
        $this->audit(AuditEvent::ChartOfAccountUpdated, $account, $actor, [
            'code' => $account->code, 'changed' => array_keys(array_diff_key($patch, ['version' => 1, 'updated_by' => 1])),
        ]);

        return response()->json(ChartOfAccountResource::make($account, detail: true)->resolve($request));
    }

    /** DELETE /admin/finance/accounts/{account} — system + referenced nodes are protected. */
    public function destroy(Request $request, ChartOfAccount $account): JsonResponse
    {
        $this->authorize('delete', $account);
        /** @var User $actor */
        $actor = $request->user();

        if ($account->children()->exists()) {
            throw new ApiException(409, 'ACCOUNT_HAS_CHILDREN', 'Reassign or remove child accounts first.');
        }

        try {
            $code = $account->code;
            $account->delete();
        } catch (QueryException) {
            // restrictOnDelete FK: a node referenced by posted lines survives (§08).
            throw new ApiException(409, 'ACCOUNT_IN_USE', 'This account has posted history and cannot be deleted.', [
                'code' => $code,
            ]);
        }

        $this->audit(AuditEvent::ChartOfAccountDeleted, $account, $actor, ['code' => $code]);

        return response()->json(null, 204);
    }

    /** @param  array<string, mixed>  $meta */
    private function audit(AuditEvent $event, ChartOfAccount $account, User $actor, array $meta): void
    {
        event(new FinanceEvent(
            audit: $event,
            broadcastType: 'finance.chart.'.$account->code,
            entityIds: [(string) $account->id],
            actor: $actor,
            targetType: 'chart_of_account',
            targetId: (string) $account->id,
            hint: ['code' => $account->code],
            auditMeta: $meta,
        ));
    }
}
