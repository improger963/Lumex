<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\OutboxMessageResource;
use App\Http\Resources\PaginatedResource;
use App\Models\OutboxMessage;
use App\Models\User;
use App\Services\Communication\Outbox;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The outbox ledger (V9 §3).
 *
 * `status` here is a fact, not an intention: a row is `sent` only because a transport
 * accepted it, and a `failed` row carries the transport's own words. That is what makes
 * resending a decision an operator can make, so resend creates a NEW row instead of
 * rewriting history — the first attempt keeps its outcome.
 *
 * Reads are filtered in SQL (channel/status/templateKey/from/to/q) with the client's
 * `'all'` sentinels accepted and ignored, so the screen's filters are the ledger's
 * indexes rather than a post-filter over whatever page happened to arrive.
 */
final class OutboxController extends Controller
{
    /** One export must fit in a browser tab; a bigger ask is a report, not a download. */
    private const EXPORT_CEILING = 2000;

    public function __construct(
        private readonly Outbox $outbox,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $perPage = (int) $request->input('pageSize', 25);
        $paginator = $this->outbox->query($this->filters($request))
            ->paginate(min(max($perPage, 1), (int) config('lumex.pagination.max_per_page', 100)))
            ->withQueryString();

        return response()->json(
            PaginatedResource::encode($paginator, fn (OutboxMessage $message): array => OutboxMessageResource::wire($message)),
        );
    }

    /**
     * The filtered set as a bare array, with the same filters as `index` and no
     * pagination — this is the CSV the ledger screen exports for an evidence request.
     */
    public function export(Request $request): JsonResponse
    {
        $rows = $this->outbox->query($this->filters($request))
            ->limit(self::EXPORT_CEILING)
            ->get();

        return response()->json(
            $rows->map(fn (OutboxMessage $message): array => OutboxMessageResource::wire($message))->all(),
        );
    }

    public function resend(Request $request, OutboxMessage $message): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $resent = $this->outbox->resend($message, $actor);

        return response()->json(OutboxMessageResource::wire($resent), 201);
    }

    /**
     * @return array{channel: string|null, status: string|null, templateKey: string|null, from: string|null, to: string|null, q: string|null}
     */
    private function filters(Request $request): array
    {
        return [
            'channel' => $request->query('channel'),
            'status' => $request->query('status'),
            'templateKey' => $request->query('templateKey'),
            'from' => $request->query('from'),
            'to' => $request->query('to'),
            'q' => $request->query('q'),
        ];
    }
}
