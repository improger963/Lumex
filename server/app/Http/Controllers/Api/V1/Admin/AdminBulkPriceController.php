<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\ConfirmBulkPrice;
use App\Actions\Pricing\PreviewBulkPrice;
use App\Http\Controllers\Controller;
use App\Http\Requests\BulkPriceConfirmRequest;
use App\Http\Requests\BulkPricePreviewRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\PriceBulkOperationResource;
use App\Models\PriceBulkOperation;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Bulk price management (Backend V5 §30 / §29).
 *
 * Preview is always side-effect-free on live prices; confirm applies exactly the
 * previewed diff, skipping anything that moved underneath. Both steps require the
 * admin-only `bulkPrices` capability, and every applied row lands in price history
 * through the single-edit writer — there is no un-audited bulk path.
 */
final class AdminBulkPriceController extends Controller
{
    public function __construct(
        private readonly PreviewBulkPrice $preview,
        private readonly ConfirmBulkPrice $confirm,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', PriceBulkOperation::class);

        $query = PriceBulkOperation::query();

        if (($status = $request->input('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($mode = $request->input('mode')) !== null && $mode !== '') {
            $query->where('mode', $mode);
        }

        $query->orderByDesc('created_at')->orderByDesc('id');

        $perPage = min((int) $request->input('pageSize', 25), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->paginate(max($perPage, 1))->withQueryString();

        return response()->json(PaginatedResource::encode(
            $paginator,
            fn (PriceBulkOperation $o) => PriceBulkOperationResource::make($o)->resolve($request),
        ));
    }

    public function show(Request $request, PriceBulkOperation $bulkOperation): JsonResponse
    {
        $this->authorize('view', $bulkOperation);

        $bulkOperation->load('items');

        return response()->json(['operation' => PriceBulkOperationResource::make($bulkOperation)->resolve($request)]);
    }

    /** POST /admin/pricing/bulk/preview — frozen diff, no live writes (§30). */
    public function preview(BulkPricePreviewRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('preview', PriceBulkOperation::class);

        $result = $this->preview->handle($actor, $request->payload());
        $operation = $result['operation'];
        $operation->load('items');

        return response()->json(['operation' => PriceBulkOperationResource::make($operation)->resolve($request)], 201);
    }

    /** POST /admin/pricing/bulk/{bulkOperation}/confirm — apply the previewed set (§30). */
    public function confirm(BulkPriceConfirmRequest $request, PriceBulkOperation $bulkOperation): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('confirm', $bulkOperation);

        $result = $this->confirm->handle($actor, $bulkOperation, $request->payload());
        $operation = $result['operation'];
        $operation->load('items');

        return response()->json([
            'operation' => PriceBulkOperationResource::make($operation)->resolve($request),
            'replayed' => (bool) $result['replayed'],
        ]);
    }
}
