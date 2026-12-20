<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\DeliveryMethodResource;
use App\Http\Resources\DeliveryQuoteResource;
use App\Http\Resources\PaginatedResource;
use App\Models\DeliveryMethod;
use App\Models\DeliveryQuote;
use App\Services\Delivery\DeliveryConfigAuditor;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Administrative delivery surface (Backend V7 §18-§24) — READ-ONLY oversight.
 * Staff inspect the configured methods, zones, rates and quote history here;
 * zone/rate configuration itself is deliberate data-entry work and never
 * inferred or fabricated (§19-§22). Every fee and window shown was computed
 * by DeliveryEngine from configured data at quote time.
 */
final class AdminDeliveryController extends Controller
{
    /** GET /admin/delivery/methods — full method catalogue including inactive. */
    public function methods(Request $request): JsonResponse
    {
        $methods = DeliveryMethod::query()->orderBy('display_order')->get();

        return response()->json([
            'methods' => $methods
                ->map(fn (DeliveryMethod $m) => DeliveryMethodResource::make($m, admin: true)->resolve($request))
                ->all(),
        ]);
    }

    /** GET /admin/delivery/methods/{method} — method with its zones and rates (§20/§21). */
    public function show(Request $request, DeliveryMethod $method): JsonResponse
    {
        $method->load(['zones' => fn ($q) => $q->orderBy('priority'), 'rates' => fn ($q) => $q->orderBy('priority')]);

        return response()->json([
            'method' => array_merge(
                DeliveryMethodResource::make($method, admin: true)->resolve($request),
                [
                    'zones' => $method->zones->map(fn ($z) => [
                        'id' => (string) $z->id,
                        'country' => $z->country,
                        'region' => $z->region,
                        'city' => $z->city,
                        'locality' => $z->locality,
                        'priority' => (int) $z->priority,
                        'isActive' => (bool) $z->is_active,
                    ])->all(),
                    'rates' => $method->rates->map(fn ($r) => [
                        'id' => (string) $r->id,
                        'zoneId' => $r->delivery_zone_id !== null ? (string) $r->delivery_zone_id : null,
                        'rateType' => $r->rate_type,
                        'amountMinor' => (int) $r->amount_minor,
                        'freeAboveMinor' => $r->free_above_minor,
                        'thresholdMinor' => $r->threshold_minor,
                        'priority' => (int) $r->priority,
                        'isActive' => (bool) $r->is_active,
                    ])->all(),
                ],
            ),
        ]);
    }

    /** GET /admin/delivery/quotes — quote history with the authoritative fee/window (§23). */
    public function quotes(Request $request): JsonResponse
    {
        $query = DeliveryQuote::query();

        if ($method = $request->input('methodId')) {
            $query->where('delivery_method_id', (int) $method);
        }

        $perPage = min((int) $request->input('pageSize', 20), (int) config('lumex.pagination.max_per_page', 100));
        $paginator = $query->latest('id')->paginate(max($perPage, 1))->withQueryString();

        return response()->json(
            PaginatedResource::encode(
                $paginator,
                fn (DeliveryQuote $quote) => DeliveryQuoteResource::make($quote)->resolve($request),
            )
        );
    }

    /**
     * GET /admin/delivery/config-conflicts — BUG-013 report. The settings
     * document is the authoritative tariff model; this endpoint surfaces where
     * the env catalogue or the delivery-engine tables still disagree with it.
     * It never picks a winner and never writes — commercial rates are only
     * ever changed by the owner, in the settings form.
     */
    public function configConflicts(DeliveryConfigAuditor $auditor): JsonResponse
    {
        return response()->json($auditor->audit());
    }
}
