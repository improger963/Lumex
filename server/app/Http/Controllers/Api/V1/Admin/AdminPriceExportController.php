<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Pricing\ExportPrices;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Price export administration (Backend V5 §31 / §29).
 *
 * Streams a LUMEX price sheet (CSV/JSON) shaped to round-trip through the importer.
 * Confidential cost is appended only when the actor holds products.costPrice — the
 * server decides, the client cannot request it — and no supplier cost lands in a
 * sheet for an unprivileged operator (§31). The export is audited; the payload is
 * marked no-store because price data is confidential.
 */
final class AdminPriceExportController extends Controller
{
    public function __construct(private readonly ExportPrices $export) {}

    public function __invoke(Request $request): Response
    {
        /** @var User $actor */
        $actor = $request->user();

        $data = $request->validate([
            'format' => ['nullable', 'string', 'in:csv,json'],
            'priceList' => ['nullable', 'string', 'max:80'],
            'categoryId' => ['nullable', 'integer'],
            'brandId' => ['nullable', 'integer'],
            'q' => ['nullable', 'string', 'max:190'],
        ]);

        $filters = array_intersect_key($data, array_flip(['priceList', 'categoryId', 'brandId', 'q']));
        $result = $this->export->handle($actor, $filters, (string) ($data['format'] ?? 'csv'));

        return response($result['content'], 200, [
            'Content-Type' => $result['mime'],
            'Content-Disposition' => sprintf('attachment; filename="%s"', $result['filename']),
            'X-Export-Rows' => (string) $result['rows'],
            'Cache-Control' => 'no-store',
        ]);
    }
}
