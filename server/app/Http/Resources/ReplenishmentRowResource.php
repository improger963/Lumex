<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Replenishment planning row projection (V4 §20 / §23).
 *
 * Wraps a ReplenishmentService::plan() array (snake_case keys) and renders the
 * camelCase contract the admin inventory-planning table consumes: productId,
 * name, sku, purchases[], available, incoming, sold, leadDays, threshold,
 * suggested, insufficientHistory, assumptions. No new facts are invented here —
 * this is a pure key-shape translation of recorded ledger/PO data.
 *
 * @mixin array<string, mixed>
 */
final class ReplenishmentRowResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var array<string, mixed> $row */
        $row = $this->resource;
        $assumptions = (array) ($row['assumptions'] ?? []);

        return [
            'productId' => (string) $row['product_id'],
            'name' => (string) $row['name'],
            'sku' => (string) $row['sku'],
            'purchases' => array_map(
                static fn (array $p): array => ['id' => (string) $p['id'], 'supplierName' => (string) $p['supplierName']],
                (array) ($row['purchases'] ?? []),
            ),
            'available' => (float) $row['available'],
            'incoming' => (float) $row['incoming'],
            'sold' => (float) $row['sold'],
            'leadDays' => $row['lead_days'] !== null ? (int) $row['lead_days'] : null,
            'minOrderQty' => $row['min_order_qty'] !== null ? (float) $row['min_order_qty'] : null,
            'threshold' => (float) $row['threshold'],
            'suggested' => (float) $row['suggested'],
            'outOfStock' => (bool) $row['out_of_stock'],
            'insufficientHistory' => (bool) $row['insufficient_history'],
            'assumptions' => [
                'lookbackDays' => (int) ($assumptions['lookbackDays'] ?? 30),
                'coverDays' => (int) ($assumptions['coverDays'] ?? 14),
                'safetyUnits' => (int) ($assumptions['safetyUnits'] ?? 0),
            ],
        ];
    }
}
