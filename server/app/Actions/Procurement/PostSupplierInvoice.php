<?php

namespace App\Actions\Procurement;

use App\Enums\AuditEvent;
use App\Enums\GoodsReceiptStatus;
use App\Enums\SupplierInvoiceStatus;
use App\Events\FinanceEvent;
use App\Exceptions\ApiException;
use App\Models\GoodsReceiptItem;
use App\Models\Supplier;
use App\Models\SupplierInvoice;
use App\Models\User;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * V8.2.3 §07 / §08 — create a draft supplier invoice with lines and run basic matching.
 *
 * The action never posts anything to the journal. It validates quantity and price
 * mismatches against receipts and records the discrepancy report in match_result.
 * Recognition (and the Dr GRNI / Cr AP posting) is a separate authorized operation.
 */
final class PostSupplierInvoice
{
    public function __construct(
        private readonly Request $request,
    ) {}

    /**
     * @param  array{invoiceNumber: string, supplierId: int, purchaseOrderId?: ?int,
     *               currency?: string, invoiceDate: string, dueDate?: ?string,
     *               notes?: ?string, referenceDocument?: ?string, idempotencyKey?: ?string,
     *               lines: list<array{goodsReceiptItemId?: ?int, sellableType?: ?string,
     *                                  sellableId?: ?int, quantity: string|int|float,
     *                                  unitPriceMinor: int, discountMinor?: int, taxMinor?: int}>}  $input
     * @return array{invoice: SupplierInvoice, replayed: bool}
     */
    public function handle(User $actor, array $input): array
    {
        $currency = $input['currency'] ?? 'AMD';

        // §07 — prevent duplicate invoice numbers within the supplier scope.
        if (($key = $input['idempotencyKey'] ?? null) !== null) {
            $existing = SupplierInvoice::query()->where('idempotency_key', $key)->first();
            if ($existing !== null) {
                return ['invoice' => $existing->load('lines'), 'replayed' => true];
            }
        }

        $supplier = Supplier::query()->findOrFail((int) $input['supplierId']);

        $dupInvoice = SupplierInvoice::query()
            ->where('supplier_id', $supplier->id)
            ->where('invoice_number', $input['invoiceNumber'])
            ->where('currency', $currency)
            ->whereNotIn('status', [SupplierInvoiceStatus::Cancelled->value, SupplierInvoiceStatus::Rejected->value])
            ->exists();

        if ($dupInvoice) {
            throw new ApiException(409, 'DUPLICATE_INVOICE', __('procurement.errors.DUPLICATE_INVOICE'));
        }

        $result = DB::transaction(function () use ($actor, $input, $supplier, $currency): SupplierInvoice {
            $discrepancies = [];
            $subtotal = 0;
            $totalTax = 0;
            $lineData = [];

            foreach ($input['lines'] as $line) {
                $qty = (float) $line['quantity'];
                $unitPrice = (int) $line['unitPriceMinor'];
                $discount = (int) ($line['discountMinor'] ?? 0);
                $tax = (int) ($line['taxMinor'] ?? 0);

                if ($qty <= 0 || $unitPrice < 0) {
                    throw new ApiException(422, 'INVALID_INVOICE_LINE', 'Invoice line quantity must be positive and unit price non-negative.');
                }

                $lineTotal = (int) round($qty * $unitPrice) - $discount + $tax;
                if ($lineTotal < 0) {
                    throw new ApiException(422, 'INVALID_INVOICE_LINE', 'Invoice line total cannot be negative.');
                }

                $grItem = null;
                $grniApplied = 0;

                if (! empty($line['goodsReceiptItemId'])) {
                    // §08/F18 — membership over posted receipts of THIS supplier's purchase
                    // orders (scoped to the invoice's PO when one is declared), never a
                    // scalar comparison against every posted receipt id.
                    $grItem = GoodsReceiptItem::query()
                        ->whereIn('goods_receipt_id', function ($q) use ($supplier, $input) {
                            $q->select('goods_receipts.id')->from('goods_receipts')
                                ->join('purchase_orders', 'purchase_orders.id', '=', 'goods_receipts.purchase_order_id')
                                ->where('goods_receipts.status', GoodsReceiptStatus::Posted->value)
                                ->where('purchase_orders.supplier_id', $supplier->id);
                            if (($poId = $input['purchaseOrderId'] ?? null) !== null) {
                                $q->where('goods_receipts.purchase_order_id', (int) $poId);
                            }
                        })
                        ->lockForUpdate()
                        ->find((int) $line['goodsReceiptItemId']);

                    if ($grItem === null) {
                        $discrepancies[] = ['type' => 'missing_receipt', 'line' => $line['goodsReceiptItemId'] ?? null];
                    } else {
                        // §08/F19 — quantity mismatch detection in exact fixed-precision
                        // decimals (decimal(14,3)); fractional already-invoiced quantities
                        // are never truncated to int, and the locked receipt item serializes
                        // concurrent matching against the same authoritative row.
                        $alreadyInvoiced = Qty::of((string) DB::table('supplier_invoice_lines')
                            ->join('supplier_invoices', 'supplier_invoices.id', '=', 'supplier_invoice_lines.supplier_invoice_id')
                            ->where('supplier_invoice_lines.goods_receipt_item_id', $grItem->id)
                            ->whereNotIn('supplier_invoices.status', [
                                SupplierInvoiceStatus::Cancelled->value,
                                SupplierInvoiceStatus::Rejected->value,
                            ])
                            ->sum('supplier_invoice_lines.quantity'));
                        $eligible = Qty::sub(Qty::of((string) $grItem->qty_accepted), $alreadyInvoiced);

                        if (Qty::gt(self::qtyString($line['quantity']), $eligible)) {
                            $discrepancies[] = ['type' => 'qty_over_eligible', 'receipt_item_id' => $grItem->id, 'eligible' => $eligible, 'invoiced' => (string) $line['quantity']];
                        }

                        // §08 — price mismatch detection against receipt unit cost.
                        if ($grItem->unit_cost_minor !== null && $unitPrice !== (int) $grItem->unit_cost_minor) {
                            $discrepancies[] = ['type' => 'price_mismatch', 'receipt_item_id' => $grItem->id,
                                'po_cost' => (int) $grItem->unit_cost_minor, 'invoice_price' => $unitPrice];
                        }

                        $grniApplied = min($lineTotal, (int) round($qty * (int) ($grItem->unit_cost_minor ?? $unitPrice)));
                    }
                }

                $subtotal += (int) round($qty * $unitPrice) - $discount;
                $totalTax += $tax;

                $lineData[] = [
                    'goods_receipt_item_id' => $grItem?->id,
                    'sellable_type' => $line['sellableType'] ?? $grItem?->sellable_type,
                    'sellable_id' => $line['sellableId'] ?? $grItem?->sellable_id,
                    'quantity' => $qty,
                    'unit_price_minor' => $unitPrice,
                    'discount_minor' => $discount,
                    'tax_minor' => $tax,
                    'line_total_minor' => $lineTotal,
                    'grni_applied_minor' => $grniApplied,
                ];
            }

            $total = $subtotal + $totalTax;

            /** @var SupplierInvoice $invoice */
            $invoice = SupplierInvoice::query()->create([
                'invoice_number' => $input['invoiceNumber'],
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $input['purchaseOrderId'] ?? null,
                'currency' => $currency,
                'invoice_date' => $input['invoiceDate'],
                'due_date' => $input['dueDate'] ?? null,
                'subtotal_minor' => $subtotal,
                'tax_minor' => $totalTax,
                'total_minor' => $total,
                'status' => SupplierInvoiceStatus::Submitted,
                'notes' => $input['notes'] ?? null,
                'reference_document' => $input['referenceDocument'] ?? null,
                'match_result' => ! empty($discrepancies) ? $discrepancies : null,
                'idempotency_key' => $input['idempotencyKey'] ?? null,
                'submitted_by' => $actor->id,
                'submitted_at' => now(),
                'version' => 1,
            ]);

            foreach ($lineData as $ld) {
                $invoice->lines()->create($ld);
            }

            return $invoice->load('lines');
        });

        event(new FinanceEvent(
            audit: AuditEvent::SupplierInvoiceSubmitted,
            broadcastType: 'finance.supplier_invoice.submitted',
            entityIds: [(string) $result->id],
            actor: $actor,
            targetType: 'supplier_invoice',
            targetId: (string) $result->id,
        ));

        return ['invoice' => $result, 'replayed' => false];
    }

    /** Exact decimal string for eligibility math; floats are normalized at scale 3 (F19). */
    private static function qtyString(mixed $quantity): string
    {
        return is_float($quantity)
            ? number_format($quantity, Qty::SCALE, '.', '')
            : Qty::of($quantity);
    }
}
