<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Inventory\StartInventoryImport;
use App\Http\Controllers\Controller;
use App\Http\Requests\ImportInventoryRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductImportResource;
use App\Models\ProductImport;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Inventory import administration (V4 §27).
 *
 * POST accepts a CSV/JSON upload of SKU → opening-quantity rows with an optional
 * default warehouse and dry-run preview, returning an import handle immediately;
 * the openings are posted in bounded, idempotent batches on the `imports` queue
 * (ProcessInventoryImport) strictly through the movement engine — never inline
 * and never as a direct balance write. GET lists/polls history and per-row error
 * reports. Scoped to the `inventory` capability via route middleware (matching
 * the product-import controller — imports have no per-model policy); only
 * `kind = inventory` imports are ever surfaced here, leaving product imports on
 * their own controller.
 */
final class AdminInventoryImportController extends Controller
{
    public function __construct(private readonly StartInventoryImport $start) {}

    public function store(ImportInventoryRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        /** @var UploadedFile $file */
        $file = $request->file('file');
        $columnMap = $request->validated('columnMap');

        $warehouseId = $request->input('warehouseId');

        $import = $this->start->handle(
            $actor,
            $file,
            $request->detectedFormat(),
            $warehouseId !== null && $warehouseId !== '' ? (int) $warehouseId : null,
            is_array($columnMap) ? $columnMap : null,
            (bool) $request->input('dryRun', false),
        );

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    public function show(Request $request, ProductImport $import): JsonResponse
    {
        abort_unless($import->kind === 'inventory', 404);

        $import->load('rows');

        return response()->json(ProductImportResource::make($import)->resolve($request));
    }

    public function index(Request $request): JsonResponse
    {
        $paginator = ProductImport::query()
            ->where('kind', 'inventory')
            ->withCount('rows')
            ->orderByDesc('created_at')
            ->paginate(min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100)))
            ->withQueryString();

        return response()->json(PaginatedResource::encode($paginator, fn (ProductImport $i) => ProductImportResource::make($i)->resolve($request)));
    }
}
