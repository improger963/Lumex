<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\AuditEvent;
use App\Enums\FinancialPeriodStatus;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\FinancialPeriodRequest;
use App\Http\Requests\PeriodTransitionRequest;
use App\Http\Resources\FinancialPeriodResource;
use App\Models\FinancialPeriod;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Financial-period administration (Backend V8 §34 / §61). Periods gate every
 * posting: the FinanceEngine refuses to write into a missing or closed period.
 * Creating a period rejects date overlaps so the engine's fail-closed resolution
 * stays unambiguous (§34). Close and reopen are distinct, audited verbs; period
 * history is never rewritten.
 */
final class AdminFinancialPeriodController extends Controller
{
    /** GET /admin/finance/periods */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialPeriod::class);

        $query = FinancialPeriod::query();
        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        $query->orderByDesc('starts_at');

        $items = $query->get();

        return response()->json([
            'items' => $items->map(fn (FinancialPeriod $p) => FinancialPeriodResource::make($p)->resolve($request))->all(),
        ]);
    }

    /** GET /admin/finance/periods/{period} */
    public function show(Request $request, FinancialPeriod $period): JsonResponse
    {
        $this->authorize('view', $period);

        return response()->json(FinancialPeriodResource::make($period, detail: true)->resolve($request));
    }

    /** POST /admin/finance/periods */
    public function store(FinancialPeriodRequest $request): JsonResponse
    {
        $this->authorize('create', FinancialPeriod::class);
        /** @var User $actor */
        $actor = $request->user();
        $data = $request->validated();

        $starts = Carbon::parse($data['startsAt'])->format('Y-m-d');
        $ends = Carbon::parse($data['endsAt'])->format('Y-m-d');

        // §34 — one unambiguous period per business date; refuse overlaps.
        $overlap = FinancialPeriod::query()
            ->where('starts_at', '<=', $ends)
            ->where('ends_at', '>=', $starts)
            ->exists();
        if ($overlap) {
            throw new ApiException(409, 'PERIOD_OVERLAP', 'A financial period already covers part of this date range.');
        }

        $period = FinancialPeriod::create([
            'code' => $data['code'],
            'name' => $data['name'],
            'starts_at' => $starts,
            'ends_at' => $ends,
            'status' => FinancialPeriodStatus::Open->value,
            'notes' => $data['notes'] ?? null,
            'version' => 1,
        ]);

        event(new FinanceEvent(
            audit: AuditEvent::FinancialPeriodCreated,
            broadcastType: 'finance.period.created',
            entityIds: [(string) $period->id],
            actor: $actor,
            targetType: 'financial_period',
            targetId: (string) $period->id,
            hint: ['code' => $period->code],
            auditMeta: ['code' => $period->code, 'starts_at' => $starts, 'ends_at' => $ends],
        ));

        return response()->json(FinancialPeriodResource::make($period, detail: true)->resolve($request), 201);
    }

    /** POST /admin/finance/periods/{period}/close — open|closing → closed (§34). */
    public function close(PeriodTransitionRequest $request, FinancialPeriod $period): JsonResponse
    {
        $this->authorize('close', $period);
        /** @var User $actor */
        $actor = $request->user();
        $status = $period->status ?? FinancialPeriodStatus::Open;

        if (! $status->canTransitionTo(FinancialPeriodStatus::Closed)) {
            throw new ApiException(409, 'PERIOD_TRANSITION_INVALID', 'This period cannot be closed from its current state.', [
                'status' => $status->value,
            ]);
        }

        $period->update([
            'status' => FinancialPeriodStatus::Closed->value,
            'closed_at' => Carbon::now(),
            'closed_by' => $actor->id,
            'version' => (int) $period->version + 1,
        ]);

        event(new FinanceEvent(
            audit: AuditEvent::FinancialPeriodClosed,
            broadcastType: 'finance.period.closed',
            entityIds: [(string) $period->id],
            actor: $actor,
            targetType: 'financial_period',
            targetId: (string) $period->id,
            hint: ['code' => $period->code],
            auditMeta: ['code' => $period->code, 'reason' => $request->input('reason')],
        ));

        return response()->json(FinancialPeriodResource::make($period, detail: true)->resolve($request));
    }

    /** POST /admin/finance/periods/{period}/reopen — authorized exception back to open (§34). */
    public function reopen(PeriodTransitionRequest $request, FinancialPeriod $period): JsonResponse
    {
        $this->authorize('reopen', $period);
        /** @var User $actor */
        $actor = $request->user();
        $status = $period->status ?? FinancialPeriodStatus::Closed;

        if (! $status->canTransitionTo(FinancialPeriodStatus::Open)) {
            throw new ApiException(409, 'PERIOD_TRANSITION_INVALID', 'Only a closed period can be reopened.', [
                'status' => $status->value,
            ]);
        }

        $period->update([
            'status' => FinancialPeriodStatus::Open->value,
            'reopened_at' => Carbon::now(),
            'reopened_by' => $actor->id,
            'version' => (int) $period->version + 1,
        ]);

        event(new FinanceEvent(
            audit: AuditEvent::FinancialPeriodReopened,
            broadcastType: 'finance.period.reopened',
            entityIds: [(string) $period->id],
            actor: $actor,
            targetType: 'financial_period',
            targetId: (string) $period->id,
            hint: ['code' => $period->code],
            auditMeta: ['code' => $period->code, 'reason' => $request->input('reason')],
        ));

        return response()->json(FinancialPeriodResource::make($period, detail: true)->resolve($request));
    }
}
