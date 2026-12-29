<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Actions\Catalog\ManagePriceLabelTemplate;
use App\Http\Controllers\Controller;
use App\Http\Requests\PriceLabelTemplateRequest;
use App\Http\Resources\PriceLabelTemplateResource;
use App\Models\PriceLabelTemplate;
use App\Models\User;
use App\Services\Catalog\PriceLabelDataService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Price-label designer admin surface (Visual Price Label Designer §1/§12).
 *
 * Two clearly separated responsibilities:
 *   • Template CRUD — create/update/duplicate/set-default/delete — is admin-only,
 *     gated by PriceLabelTemplatePolicy on `priceLabels.manage`.
 *   • Label data resolution — the batch that binds real products + engine prices to
 *     a design — is open to any holder of `priceLabels` OR `priceLabels.manage`
 *     (product staff generate & print, §1/§6).
 *
 * The controller does no pricing math and never touches confidential cost/margin:
 * it authorises, validates shape and delegates real money to PriceLabelDataService
 * (which is the single authority for product + price data on a sticker).
 */
final class AdminPriceLabelController extends Controller
{
    public function __construct(
        private readonly ManagePriceLabelTemplate $templates,
        private readonly PriceLabelDataService $labels,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', PriceLabelTemplate::class);

        $items = PriceLabelTemplate::query()->defaultFirst()->get();

        return response()->json([
            'items' => PriceLabelTemplateResource::collection($items)->resolve($request),
        ]);
    }

    public function show(Request $request, PriceLabelTemplate $template): JsonResponse
    {
        $this->authorize('view', $template);

        return response()->json(PriceLabelTemplateResource::make($template)->resolve($request));
    }

    public function store(PriceLabelTemplateRequest $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('create', PriceLabelTemplate::class);

        $template = $this->templates->create($actor, $request->validated());

        return response()->json(PriceLabelTemplateResource::make($template)->resolve($request), 201);
    }

    public function update(PriceLabelTemplateRequest $request, PriceLabelTemplate $template): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('update', $template);

        $updated = $this->templates->update($actor, $template, $request->validated());

        return response()->json(PriceLabelTemplateResource::make($updated)->resolve($request));
    }

    public function duplicate(Request $request, PriceLabelTemplate $template): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('duplicate', $template);

        $copy = $this->templates->duplicate($actor, $template);

        return response()->json(PriceLabelTemplateResource::make($copy)->resolve($request), 201);
    }

    public function setDefault(Request $request, PriceLabelTemplate $template): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('setDefault', $template);

        $updated = $this->templates->setDefault($actor, $template);

        return response()->json(PriceLabelTemplateResource::make($updated)->resolve($request));
    }

    public function destroy(Request $request, PriceLabelTemplate $template): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('delete', $template);

        $this->templates->delete($actor, $template);

        return response()->json(null, 204);
    }

    /**
     * POST /admin/price-labels/labels — bind real products/variants + engine prices
     * to a bounded batch of sellables in ONE request (§6/§10; never one call per
     * product). Staff-readable surface (both capabilities), audited implicitly by the
     * print step rather than on every preview.
     */
    public function labels(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('viewAny', PriceLabelTemplate::class);

        $data = $request->validate([
            'targets' => ['required', 'array', 'max:200'],
            'targets.*.type' => ['required', 'string', 'in:product,variant'],
            'targets.*.id' => ['required', 'integer', 'min:1'],
        ]);

        $resolved = $this->labels->resolve($data['targets'], $actor);

        return response()->json(['items' => $resolved]);
    }

    /**
     * POST /admin/price-labels/print-log — record that a batch was actually sent to a
     * printer (§12). Only the resolved count + template + language set is stored; no
     * product row is mutated and no confidential field is written.
     */
    public function printLog(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();
        $this->authorize('viewAny', PriceLabelTemplate::class);

        $data = $request->validate([
            'templateId' => ['nullable', 'integer', 'min:1'],
            'labelCount' => ['required', 'integer', 'min:0', 'max:100000'],
            'mode' => ['nullable', 'string', 'in:standard,thermal'],
            'languages' => ['nullable', 'array', 'max:3'],
            'languages.*' => ['string', 'in:hy,ru'],
        ]);

        $this->templates->recordPrint($actor, [
            'templateId' => $data['templateId'] ?? null,
            'labelCount' => (int) $data['labelCount'],
            'mode' => $data['mode'] ?? null,
            'languages' => $data['languages'] ?? [],
        ]);

        return response()->json(['recorded' => true]);
    }
}
