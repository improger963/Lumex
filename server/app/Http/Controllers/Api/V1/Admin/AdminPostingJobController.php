<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\PostingJobStatus;
use App\Http\Controllers\Controller;
use App\Http\Resources\FinancialPostingJobResource;
use App\Http\Resources\PaginatedResource;
use App\Models\FinancialPostingJob;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Posting-outbox console (Backend V8.2 §42). Read-only visibility into the durable
 * financial posting intents that the domain layers enqueue and the sweep resolves:
 * which postings are pending, retrying, posted or parked as failed. There is no
 * mutation verb — an operator observes and the coordinator resolves. This is the
 * "visible / reconcilable" guarantee of the integration layer, not an editing surface.
 */
final class AdminPostingJobController extends Controller
{
    /** GET /admin/finance/posting-jobs — filterable, paginated posting intents. */
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', FinancialPostingJob::class);

        $query = FinancialPostingJob::query();

        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($domain = $request->input('sourceDomain')) !== null && $domain !== '') {
            $query->where('source_domain', $domain);
        }
        if (($type = $request->input('postingType')) !== null && $type !== '') {
            $query->where('posting_type', $type);
        }
        if ($request->boolean('unresolved')) {
            $query->unresolved();
        }
        if (($q = trim((string) $request->input('q', ''))) !== '') {
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(fn ($w) => $w->where('source_event_id', 'like', $like)
                ->orWhere('source_record_id', 'like', $like));
        }

        $pendingFirst = PostingJobStatus::Pending->value;
        $query->orderByRaw('CASE WHEN status = ? THEN 0 ELSE 1 END', [$pendingFirst])
            ->orderBy('available_at')
            ->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (FinancialPostingJob $j) => FinancialPostingJobResource::make($j)->resolve($request),
        ));
    }

    /** GET /admin/finance/posting-jobs/{job} */
    public function show(Request $request, FinancialPostingJob $job): JsonResponse
    {
        $this->authorize('view', $job);

        return response()->json(FinancialPostingJobResource::make($job, detail: true)->resolve($request));
    }
}
