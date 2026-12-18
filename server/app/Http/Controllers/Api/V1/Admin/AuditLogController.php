<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\AuditEvent;
use App\Http\Controllers\Controller;
use App\Http\Resources\AuditLogResource;
use App\Models\AuditLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Security audit trail (identity §16).
 *
 * GET /admin/audit-logs  — list, filter by event, actor, since, target type
 * and free-text search (the storefront audit console filters by entity type
 * and a search box, so both are served here rather than guessed client-side)
 *
 * Never returns password / token / cookie material (RecordAuditEvent strips
 * those before they hit the DB, but the Action also enforces immutability
 * via AuditLog::booted()).
 */
final class AuditLogController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', AuditLog::class);

        $perPage = min(
            (int) $request->query('pageSize', (string) config('lumex.pagination.per_page', 25)),
            (int) config('lumex.pagination.max_per_page', 100),
        );

        $event = $request->query('event');
        $since = $request->query('since');
        $actor = $request->query('actorId');
        $targetType = $request->query('targetType');
        $search = $request->query('search');

        $query = AuditLog::query()
            ->event(is_string($event) ? $event : null)
            ->since(is_string($since) ? Carbon::parse($since) : null)
            ->actor(is_numeric($actor) ? (int) $actor : null)
            ->orderByDesc('occurred_at');

        if (is_string($targetType) && $targetType !== '') {
            $query->where('target_type', $targetType);
        }

        if (is_string($search) && trim($search) !== '') {
            $needle = '%'.trim($search).'%';
            $query->where(
                fn ($q) => $q->where('event', 'like', $needle)
                    ->orWhere('target_type', 'like', $needle)
                    ->orWhere('target_id', 'like', $needle)
                    ->orWhere('actor_email', 'like', $needle),
            );
        }

        $paginator = $query->paginate($perPage)->withQueryString();

        return response()->json([
            'items' => $paginator
                ->getCollection()
                ->map(fn (AuditLog $row) => AuditLogResource::make($row)->resolve($request))
                ->all(),
            'page' => $paginator->currentPage(),
            'pageSize' => $paginator->perPage(),
            'total' => $paginator->total(),
            'totalPages' => $paginator->lastPage(),
            'events' => array_column(AuditEvent::cases(), 'value'),
        ]);
    }
}
