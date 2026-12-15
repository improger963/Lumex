<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\StartProductImport;
use App\Http\Controllers\Controller;
use App\Http\Requests\ImportProductsRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductImportResource;
use App\Models\ProductImport;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Catalog import administration (V3 §19 / §15).
 *
 * POST accepts a CSV/JSON upload (create / update / upsert, optional dry-run
 * preview) and returns an import handle immediately — the heavy lifting runs in
 * bounded, idempotent batches on the Redis-backed queue (ProcessProductImport),
 * never inline in the request (§19). GET polls per-row progress and preserved
 * validation errors. The uploaded file is stored on the private disk; no internal
 * URL or remote source is ever fetched synchronously here (§19). Protected by the
 * `products` capability.
 */
final class AdminCatalogImportController extends Controller
{
    public function __construct(private readonly StartProductImport $start) {}

    public function store(ImportProductsRequest $request): JsonResponse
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
            ->withCount('rows')
            ->orderByDesc('created_at')
            ->paginate(min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100)))
            ->withQueryString();

        return response()->json(PaginatedResource::encode($paginator, fn (ProductImport $i) => ProductImportResource::make($i)->resolve($request)));
    }
}
