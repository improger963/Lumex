<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\ApproveTabAmImport;
use App\Actions\Catalog\StartProductImport;
use App\Actions\Catalog\StartTabAmImport;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Requests\ApproveTabAmImportRequest;
use App\Http\Requests\ImportProductsRequest;
use App\Http\Requests\StartTabAmImportRequest;
use App\Http\Requests\StartTabAmSingleRequest;
use App\Http\Requests\TabAmRunControlRequest;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\ProductImportResource;
use App\Models\Category;
use App\Models\ProductImport;
use App\Models\TabamStagingRow;
use App\Models\User;
use App\Services\Import\TabAmReconcileService;
use App\Services\Import\TabAmStagingService;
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

    /**
     * Open a bounded TAB.am category scan (§source ingestion). Returns 202 + a
     * poll handle immediately; the guarded fetch runs on the imports queue and the
     * import parks in `awaiting_approval` once a batch of previews is ready.
     */
    public function startTabAm(StartTabAmImportRequest $request, StartTabAmImport $start): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $v = $request->validated();

        $import = $start->handle($actor, [
            'category_url' => (string) $v['categoryUrl'],
            'category_id' => isset($v['categoryId']) ? (int) $v['categoryId'] : null,
            'brand_map' => is_array($v['brandMap'] ?? null) ? $v['brandMap'] : [],
        ]);

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    /**
     * Private staging overview: baseline counters, preserved TAB-code collisions,
     * live duplicate cross-check, per-section coverage and the durable
     * reconciliation/enrichment pipeline state. Cost-bearing fields are absent
     * here; only opaque counts are exposed.
     */
    public function tabamStagingStatus(Request $request, TabAmStagingService $staging, TabAmReconcileService $reconcile): JsonResponse
    {
        return response()->json([...$staging->status(), 'reconcile' => $reconcile->snapshot()]);
    }

    /**
     * Paginated private staging table (ALL tab). Works fully offline: rows come
     * from the locally loaded dataset plus whatever reconciliation has genuinely
     * resolved. Cost figures follow products.costPrice (§6).
     */
    public function tabamStagingRows(Request $request, TabAmStagingService $staging): JsonResponse
    {
        $canCost = $request->user()?->canPermission('products.costPrice') ?? false;
        $v = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'state' => ['nullable', 'string', 'in:candidate,review,existing'],
            'category' => ['nullable', 'integer', 'min:1'],
            'section' => ['nullable', 'string', 'max:120'],
            'url' => ['nullable', 'string', 'in:missing,resolved'],
            'page' => ['nullable', 'integer', 'min:1', 'max:100000'],
            'perPage' => ['nullable', 'integer', 'min:5', 'max:100'],
        ]);

        return response()->json($staging->rows(array_filter([
            'q' => $v['q'] ?? null,
            'state' => $v['state'] ?? null,
            'category' => isset($v['category']) ? (int) $v['category'] : null,
            'section' => $v['section'] ?? null,
            'url' => $v['url'] ?? null,
            'page' => (int) ($v['page'] ?? 1),
            'per_page' => (int) ($v['perPage'] ?? 25),
        ], static fn ($x) => $x !== null && $x !== ''), $canCost));
    }

    /**
     * Start (or report) the reconciliation walk over the stored listing pages.
     * action=cancel stops it cooperatively. The exact supplier failure reason is
     * always carried in the snapshot — the UI never has to guess.
     */
    public function tabamStagingReconcile(Request $request, TabAmReconcileService $reconcile): JsonResponse
    {
        $action = (string) $request->input('action', 'start');
        abort_unless(in_array($action, ['start', 'cancel'], true), 422);

        $out = $action === 'cancel' ? $reconcile->cancel() : $reconcile->start();

        return response()->json($out, $action === 'start' ? 202 : 200);
    }

    /**
     * Start (or return the single open) resumable staging run walked in groups
     * of ten on the imports queue. 202 + the same poll handle as every import.
     */
    public function startTabAmStaging(Request $request, TabAmStagingService $staging): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        if (TabamStagingRow::query()->count() === 0) {
            throw new ApiException(422, 'TABAM_STAGING_EMPTY', __('catalog.errors.TABAM_STAGING_EMPTY'));
        }
        $section = is_string($request->input('section')) ? (string) $request->input('section') : null;

        $import = $staging->startRun($actor, array_filter(['section' => $section]));

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    /**
     * Prepare an explicit operator selection from the staging table for review.
     * Runs the same classification as the queued group walk and answers with the
     * authoritative per-row review state — no catalog record is created here.
     */
    public function tabamStagingPrepare(Request $request, TabAmStagingService $staging): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $v = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:40'],
            'ids.*' => ['integer', 'min:1'],
        ]);

        return response()->json($staging->stageSelected($actor, array_map('intval', $v['ids'])));
    }

    /**
     * Single-product preview of one verified TAB.am detail URL (queued, no writes).
     */
    public function startTabAmSingle(StartTabAmSingleRequest $request, StartTabAmImport $start): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $v = $request->validated();

        $import = $start->handleSingle(
            $actor,
            (string) $v['productUrl'],
            isset($v['categoryId']) ? (int) $v['categoryId'] : null,
        );

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    /**
     * Guarded section/pagination discovery over public TAB.am HTML (allowlisted
     * HTTPS host, robots, rate and byte ceilings enforced by the fetch guard).
     */
    public function startTabAmDiscover(StartTabAmImportRequest $request, StartTabAmImport $start): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $import = $start->handleDiscovery($actor, (string) $request->validated('categoryUrl'));

        return response()->json(ProductImportResource::make($import)->resolve($request), 202);
    }

    /**
     * Cooperative run control (pause / resume / cancel / retry / next group).
     * Always answers with the authoritative post-transition status; partial
     * review rows and the cursor are retained for every verb.
     */
    public function tabamControl(TabAmRunControlRequest $request, ProductImport $import, TabAmStagingService $staging): JsonResponse
    {
        $out = $staging->control($import, (string) $request->validated('action'));

        return response()->json($out, $out['ok'] ? 200 : 409);
    }

    /**
     * Create-only approval of the selected preview rows. Each accepted row is
     * revalidated at apply time; unapproved rows and the review tail are left as
     * they were (§14).
     */
    public function approveTabAm(ApproveTabAmImportRequest $request, ProductImport $import, ApproveTabAmImport $approve): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $decisions = [];
        foreach ((array) $request->validated('rows') as $d) {
            $decisions[] = [
                'row_id' => (int) $d['rowId'],
                'sku' => $d['sku'] ?? null,
                'name_hy' => $d['nameHy'] ?? null,
                'name_ru' => $d['nameRu'] ?? null,
                'description_hy' => $d['descriptionHy'] ?? null,
                'description_ru' => $d['descriptionRu'] ?? null,
                'category_id' => $d['categoryId'] ?? null,
                'brand_id' => $d['brandId'] ?? null,
                'cost' => isset($d['cost']) ? (string) $d['cost'] : null,
                'price' => isset($d['price']) ? (string) $d['price'] : null,
                'color_hy' => $d['colorHy'] ?? null,
                'parent_import_row_id' => $d['parentImportRowId'] ?? null,
                'parent_product_id' => $d['parentProductId'] ?? null,
                'confirm_active_parent' => (bool) ($d['confirmActiveParent'] ?? false),
                'images' => $d['images'] ?? null,
            ];
        }

        $outcomes = $approve->handle($actor, $import, $decisions);

        return response()->json(['results' => $outcomes]);
    }

    public function show(Request $request, ProductImport $import): JsonResponse
    {
        $import->load('rows');

        $payload = ProductImportResource::make($import)->resolve($request);

        // TAB.am runs carry a deterministic LUMEX-category suggestion derived from
        // the source URL path (deepest slug match). It is an announcement for the
        // operator to accept or override — never a silent selection.
        if (($import->source_kind ?? '') === 'tabam' && is_array($payload)) {
            $suggested = $this->suggestCategoryId((string) ($import->source_url ?? ''));
            if ($suggested !== null) {
                $payload['suggestedCategoryId'] = $suggested;
            }
        }

        return response()->json($payload);
    }

    /**
     * Deepest source-URL path segment matching a real category slug (TAB uses the
     * same transliterated slugs LUMEX stores). Ambiguity resolves to the deepest
     * (most specific) segment; no match returns null instead of a first-row guess.
     */
    private function suggestCategoryId(string $url): ?int
    {
        $path = (string) parse_url($url, PHP_URL_PATH);
        if ($path === '' || ! str_starts_with($path, '/')) {
            return null;
        }

        $slugs = array_values(array_filter(array_map(
            static fn (string $s): string => str_replace('_', '-', mb_strtolower(trim($s))),
            explode('/', $path),
        ), static fn (string $s): bool => $s !== '' && ! str_contains($s, '.')));
        if ($slugs === []) {
            return null;
        }

        // Deepest first: a subcategory beats its parent, and nothing beats no match.
        foreach (array_reverse($slugs) as $slug) {
            $id = Category::query()->where('slug', $slug)->value('id');
            if ($id !== null) {
                return (int) $id;
            }
        }

        return null;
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
