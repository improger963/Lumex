<?php

namespace App\Actions\Procurement;

use App\Actions\Inventory\Concerns\RecordsInventoryMutation;
use App\Actions\Procurement\Concerns\PurchaseOrderMath;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\PurchaseOrder;
use App\Models\User;
use App\Services\Inventory\SellableItems;
use App\Support\CatalogCache;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Revise a draft purchase order (V4 §16).
 *
 * Lines and commercial figures may change only while the document is
 * editable — approval freezes everything, so this action refuses post-approval
 * writes outright instead of producing a second competing snapshot. Line
 * replacement is wholesale (delete + re-add); receipts can only exist on
 * approved POs, so no history references the removed rows.
 */
final class UpdatePurchaseOrder
{
    use PurchaseOrderMath;
    use RecordsInventoryMutation;

    public function __construct(
        private readonly Request $request,
        private readonly SellableItems $sellables,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array{orderDate?: ?string, expectedDate?: ?string, currency?: ?string, notes?: ?string, discountMinor?: int, taxMinor?: int, shippingMinor?: int, lines?: list<array<string, mixed>>}  $input
     * @return array{order: PurchaseOrder}
     */
    public function handle(User $actor, PurchaseOrder $order, array $input): array
    {
        $result = DB::transaction(function () use ($order, $input) {
            /** @var PurchaseOrder $fresh */
            $fresh = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();

            if (! $fresh->status->isEditable()) {
                throw new ApiException(409, 'PO_LOCKED', __('procurement.errors.PO_LOCKED'));
            }

            foreach (['orderDate' => 'order_date', 'expectedDate' => 'expected_date', 'currency' => 'currency', 'notes' => 'notes'] as $inKey => $column) {
                if (array_key_exists($inKey, $input)) {
                    $fresh->{$column} = $input[$inKey];
                }
            }

            if (array_key_exists('lines', $input)) {
                if (empty($input['lines'])) {
                    throw new ApiException(422, 'PO_LINES_REQUIRED', __('procurement.errors.PO_LINES_REQUIRED'));
                }

                $fresh->items()->delete();

                $computed = [];
                foreach ($input['lines'] as $line) {
                    $sellable = $this->sellables->resolve((string) $line['sellableType'], (int) $line['sellableId']);
                    $qty = Qty::of($line['qty']);

                    if (! Qty::isPositive($qty)) {
                        throw new ApiException(422, 'ZERO_QUANTITY', __('inventory.errors.ZERO_QUANTITY'));
                    }

                    $unitPriceMinor = isset($line['unitPrice']) && $line['unitPrice'] !== ''
                        ? $this->toMinor($line['unitPrice'])
                        : null;

                    if ($unitPriceMinor === null) {
                        throw new ApiException(422, 'PO_LINE_PRICE_REQUIRED', __('procurement.errors.PO_LINE_PRICE_REQUIRED'));
                    }

                    $lineData = ['qty' => $qty, 'unitPriceMinor' => $unitPriceMinor, 'discountMinor' => (int) ($line['discountMinor'] ?? 0)];

                    $fresh->items()->create([
                        'sellable_type' => $sellable['type'],
                        'sellable_id' => $sellable['id'],
                        'product_id' => $sellable['product']->id,
                        'variant_id' => $sellable['variant']?->id,
                        'qty_ordered' => $qty,
                        'unit_price_minor' => $unitPriceMinor,
                        'discount_minor' => $lineData['discountMinor'],
                        'tax_rate' => $line['taxRate'] ?? null,
                        'line_total_minor' => $this->lineTotalMinor($lineData),
                    ]);

                    $computed[] = $lineData;
                }

                $fresh->fill($this->documentTotals($computed, $input));
            }

            $fresh->save();
            $this->bumpVersion($fresh);

            return $fresh;
        });

        $this->emit(
            $this->request,
            AuditEvent::PurchaseOrderUpdated,
            'purchase_order.updated',
            'purchase_order',
            (string) $result->id,
            [],
            $actor,
            hint: ['status' => $result->status->value],
            changedFields: ['lines', 'totals'],
            auditMeta: ['po_number' => $result->po_number],
        );

        // Draft revision changes PO summaries only; nothing has touched balances (§25).
        $this->invalidateInventory($this->cache, ['purchase']);

        return ['order' => $result->load('items')];
    }
}
