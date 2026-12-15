<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\ExportProducts;
use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Catalog export administration (V3 §20 / §15).
 *
 * Streams a LUMEX-formatted CSV/JSON for a filtered selection or explicit ids.
 * Confidential commercial columns (cost price, source refs) are appended only
 * when the actor holds products.costPrice — the server decides, the client cannot
 * request them (§20). Every emitted cell passes a spreadsheet formula-injection
 * guard so a crafted value cannot execute on open, and no credentials or customer
 * data are included. The export itself is audited (row contents never are).
 */
final class AdminCatalogExportController extends Controller
{
    public function __construct(private readonly ExportProducts $export) {}

    public function __invoke(Request $request): Response
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('viewAny', Product::class);

        $data = $request->validate([
            'format' => ['nullable', 'string', 'in:csv,json'],
            'ids' => ['nullable', 'array'],
            'ids.*' => ['integer'],
            'q' => ['nullable', 'string', 'max:190'],
            'categoryId' => ['nullable', 'integer'],
            'brandId' => ['nullable', 'integer'],
            'featured' => ['nullable', 'boolean'],
        ]);

        $filters = array_intersect_key($data, array_flip(['q', 'categoryId', 'brandId', 'featured']));
        $result = $this->export->handle($actor, $filters, (string) ($data['format'] ?? 'csv'), array_map('intval', $data['ids'] ?? []));

        return response($result['content'], 200, [
            'Content-Type' => $result['mime'],
            'Content-Disposition' => sprintf('attachment; filename="%s"', $result['filename']),
            'X-Export-Rows' => (string) $result['rows'],
            'Cache-Control' => 'no-store',
        ]);
    }
}
