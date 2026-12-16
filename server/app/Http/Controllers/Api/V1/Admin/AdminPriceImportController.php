<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\StartPriceImport;
use App\Http\Controllers\Controller;
use App\Http\Requests\ImportPricesRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductImportResource;
use App\Models\ProductImport;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Price import administration (Backend V5 §31 / §29).
 *
 * POST accepts a CSV/JSON price sheet (create / update / upsert, optional dry-run
 * preview) and returns an import handle immediately — rows are validated inline, the
 * heavy applying runs in bounded batches on the Redis-backed queue (ProcessPriceImport),
 * never in the request. GET polls per-row progress and preserved validation errors.
 * Reuses the durable import tables under the `prices` kind. Gated on the dedicated
 * `priceListImport` capability (§32); the uploaded file lives on the private disk.
 */
final class AdminPriceImportController extends Controller
{
    public function __construct(private readonly StartPriceImport $start) {}

    public function store(ImportPricesRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        /** @var UploadedFile $file */
        $file = $request->file('file');
        $columnMap = $request->validated('columnMap');

        $import = $this->start->handle(
            $actor,
            $file,
            $request->detectedFormat(),
            (string) $request->validated('mode'),
            is_array($columnMap) ? $columnMap : null,
            (bool) $request->input('dryRun', false),
        );

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    public function show(Request $request, ProductImport $import): JsonResponse
    {
        $import->load('rows');

        return response()->json(ProductImportResource::make($import)->resolve($request));
    }

    public function index(Request $request): JsonResponse
    {
        $paginator = ProductImport::query()
            ->where('kind', 'prices')
            ->withCount('rows')
            ->orderByDesc('created_at')
            ->paginate(min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100)))
            ->withQueryString();

        return response()->json(PaginatedResource::encode($paginator, fn (ProductImport $i) => ProductImportResource::make($i)->resolve($request)));
    }
}
