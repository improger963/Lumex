<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\FinancialPostingType;
use App\Enums\GoodsReceiptStatus;
use App\Enums\PostingDirection;
use App\Enums\PostingJobStatus;
use App\Enums\ProductStatus;
use App\Enums\PurchaseOrderStatus;
use App\Enums\SupplierInvoiceStatus;
use App\Enums\SupplierPaymentStatus;
use App\Enums\SupplierReturnStatus;
use App\Models\ChartOfAccount;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialPostingJob;
use App\Models\GoodsReceipt;
use App\Models\GoodsReceiptItem;
use App\Models\GrniBalance;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\PurchaseOrderItem;
use App\Models\Role;
use App\Models\Supplier;
use App\Models\SupplierAdvance;
use App\Models\SupplierInvoice;
use App\Models\SupplierInvoiceLine;
use App\Models\SupplierPayable;
use App\Models\SupplierPayment;
use App\Models\SupplierReturn;
use App\Models\User;
use App\Models\Warehouse;
use App\Services\Finance\Integration\SupplierLedger;
use Database\Seeders\ChartOfAccountsSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Contract coverage for the Backend V8.2.3 SUPPLIER & PROCUREMENT ACCOUNTING cycle.
 *
 * Exercises {@see SupplierLedger} boundaries directly: goods-receipt GRNI creation,
 * invoice recognition Dr GRNI / Cr AP with cost adjustment, payment splitting between
 * payable allocations and advance recording, advance allocation settlement, and
 * return recognition with the invoiced / uninvoiced debit choice. Idempotency,
 * zero-cost guards and admin RBAC visibility are asserted alongside.
 */
final class SupplierAccountingContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(ChartOfAccountsSeeder::class);
    }

    // ── §05 goods receipt → GRNI ─────────────────────────────────────────────

    public function test_goods_receipt_posts_inventory_debit_against_grni_credit(): void
    {
        $receipt = $this->makeReceipt(costMinor: 6_000);

        $this->ledger()->onGoodsReceiptPosted($receipt, acceptedCostMinor: 6_000, actor: $this->admin());

        $entry = $this->entry('gr:'.$receipt->id.':cost:6000');
        $this->assertLine($entry, PostingDirection::Debit, '1210', 6_000);  // inventory
        $this->assertLine($entry, PostingDirection::Credit, '2020', 6_000); // GRNI

        $grni = GrniBalance::query()->where('goods_receipt_id', $receipt->id)->sole();
        $this->assertSame(6_000, $grni->received_minor);
        $this->assertSame(0, $grni->invoiced_minor);
        $this->assertSame('open', $grni->status->value);
    }

    public function test_zero_cost_receipt_never_fabricates_a_grni_entry(): void
    {
        $receipt = $this->makeReceipt(costMinor: 0);

        $this->ledger()->onGoodsReceiptPosted($receipt, acceptedCostMinor: 0, actor: $this->admin());

        $this->assertSame(0, GrniBalance::query()->where('goods_receipt_id', $receipt->id)->count());
        $this->assertSame(0, FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::GoodsReceiptRecognized->value)->count());
    }

    public function test_replaying_the_same_receipt_does_not_double_post(): void
    {
        $receipt = $this->makeReceipt(costMinor: 4_000);

        $this->ledger()->onGoodsReceiptPosted($receipt, 4_000, $this->admin());
        $this->ledger()->onGoodsReceiptPosted($receipt, 4_000, $this->admin());

        $this->assertSame(1, GrniBalance::query()->where('goods_receipt_id', $receipt->id)->count());
        $this->assertSame(1, FinancialPostingJob::query()
            ->where('source_event_id', 'gr:'.$receipt->id.':cost:4000')->count());
    }

    // ── §10 invoice recognition ──────────────────────────────────────────────

    public function test_recognized_invoice_offsets_grni_and_creates_payable(): void
    {
        $supplier = $this->makeSupplier();
        $receipt = $this->makeReceipt(costMinor: 5_000, supplier: $supplier);
        $this->ledger()->onGoodsReceiptPosted($receipt, 5_000, $this->admin());

        $invoice = $this->makeInvoice($supplier, total: 5_000, grniApplied: 5_000, purchaseOrderId: $receipt->purchase_order_id);

        $this->ledger()->onInvoiceRecognized($invoice, grniAppliedMinor: 5_000, costAdjustmentMinor: 0, actor: $this->admin());

        $entry = $this->entry('sinvoice:'.$invoice->id.':total:5000');
        $this->assertLine($entry, PostingDirection::Debit, '2020', 5_000); // GRNI
        $this->assertLine($entry, PostingDirection::Credit, '2010', 5_000); // AP

        $payable = SupplierPayable::query()->where('supplier_invoice_id', $invoice->id)->sole();
        $this->assertSame(5_000, $payable->obligated_minor);
        $this->assertSame('open', $payable->status->value);

        $receiptGrni = GrniBalance::query()->where('goods_receipt_id', $receipt->id)->sole();
        $this->assertSame(5_000, $receiptGrni->invoiced_minor);
        $this->assertSame('fully_invoiced', $receiptGrni->status->value);
    }

    public function test_price_variance_capitalises_the_adjustment_into_inventory(): void
    {
        $supplier = $this->makeSupplier();
        $receipt = $this->makeReceipt(costMinor: 8_000, supplier: $supplier);
        $this->ledger()->onGoodsReceiptPosted($receipt, 8_000, $this->admin());

        // Invoice totals 10_000 but only 8_000 offsets GRNI → 2_000 variance to inventory.
        $invoice = $this->makeInvoice($supplier, total: 10_000, grniApplied: 8_000, purchaseOrderId: $receipt->purchase_order_id);
        $this->ledger()->onInvoiceRecognized($invoice, grniAppliedMinor: 8_000, costAdjustmentMinor: 2_000, actor: $this->admin());

        $entry = $this->entry('sinvoice:'.$invoice->id.':total:10000');
        $this->assertLine($entry, PostingDirection::Debit, '2020', 8_000);
        $this->assertLine($entry, PostingDirection::Debit, '1210', 2_000);
        $this->assertLine($entry, PostingDirection::Credit, '2010', 10_000);
        $this->assertSame(10_000, (int) $entry->total_debit_minor);
        $this->assertSame(10_000, (int) $entry->total_credit_minor);
    }

    // ── §13 payment confirmation (allocated + unallocated) ───────────────────

    public function test_allocated_payment_debits_payable_and_credits_bank(): void
    {
        $supplier = $this->makeSupplier();
        $payable = $this->makePayable($supplier, obligated: 12_000);
        $payment = $this->makePayment($supplier, amount: 12_000, method: 'bank_transfer');

        $payment->allocations()->create([
            'supplier_payable_id' => $payable->id,
            'allocated_minor' => 12_000,
            'source_event_id' => 'spayment:'.$payment->id.':payable:'.$payable->id,
        ]);

        $this->ledger()->onPaymentConfirmed($payment->load('allocations'), $this->admin());

        $entry = $this->entry('spayment:'.$payment->id.':alloc:12000');
        $this->assertLine($entry, PostingDirection::Debit, '2010', 12_000);
        $this->assertLine($entry, PostingDirection::Credit, '1020', 12_000); // bank

        $payable->refresh();
        $this->assertSame(12_000, $payable->settled_minor);
        $this->assertSame('settled', $payable->status->value);
    }

    public function test_unallocated_payment_lands_as_advance_asset(): void
    {
        $supplier = $this->makeSupplier();
        $payment = $this->makePayment($supplier, amount: 3_000, method: 'cash');

        $this->ledger()->onPaymentConfirmed($payment, $this->admin());

        $entry = $this->entry('spayment:'.$payment->id.':advance:3000');
        $this->assertLine($entry, PostingDirection::Debit, '1120', 3_000); // supplier_advance
        $this->assertLine($entry, PostingDirection::Credit, '1010', 3_000); // cash

        $advance = SupplierAdvance::query()->where('supplier_id', $supplier->id)->sole();
        $this->assertSame(3_000, $advance->advanced_minor);
        $this->assertSame(0, $advance->allocated_minor);
    }

    public function test_mixed_payment_posts_two_balanced_entries_never_double_cash(): void
    {
        $supplier = $this->makeSupplier();
        $payable = $this->makePayable($supplier, obligated: 7_000);
        $payment = $this->makePayment($supplier, amount: 10_000, method: 'bank_transfer');

        $payment->allocations()->create([
            'supplier_payable_id' => $payable->id,
            'allocated_minor' => 7_000,
            'source_event_id' => 'spayment:'.$payment->id.':payable:'.$payable->id,
        ]);

        $this->ledger()->onPaymentConfirmed($payment->load('allocations'), $this->admin());

        // 7_000 allocated → Dr AP / Cr bank.
        $alloc = $this->entry('spayment:'.$payment->id.':alloc:7000');
        $this->assertLine($alloc, PostingDirection::Debit, '2010', 7_000);
        $this->assertLine($alloc, PostingDirection::Credit, '1020', 7_000);
        // 3_000 unallocated → Dr advance / Cr bank.
        $adv = $this->entry('spayment:'.$payment->id.':advance:3000');
        $this->assertLine($adv, PostingDirection::Debit, '1120', 3_000);
        $this->assertLine($adv, PostingDirection::Credit, '1020', 3_000);

        // Cash/bank total outflow is 10_000 (never double-posted).
        $bankOut = FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::SupplierPaymentConfirmed->value)
            ->count() + FinancialPostingJob::query()
            ->where('posting_type', FinancialPostingType::SupplierAdvanceRecorded->value)
            ->count();
        $this->assertSame(2, $bankOut);
    }

    // ── §14 advance allocation (settlement, not new cash) ────────────────────

    public function test_allocating_an_advance_settles_payable_without_touching_cash(): void
    {
        $supplier = $this->makeSupplier();
        $advance = SupplierAdvance::query()->create([
            'supplier_id' => $supplier->id, 'currency' => 'AMD',
            'advanced_minor' => 4_000, 'allocated_minor' => 0, 'status' => 'active', 'version' => 1,
        ]);
        $payable = $this->makePayable($supplier, obligated: 10_000);

        $this->ledger()->allocateAdvance($advance, $payable, amountMinor: 4_000, actor: $this->admin());

        $entry = $this->entry('advance:'.$advance->id.':payable:'.$payable->id.':alloc:4000');
        $this->assertLine($entry, PostingDirection::Debit, '2010', 4_000);
        $this->assertLine($entry, PostingDirection::Credit, '1120', 4_000);
        // Cash / bank untouched.
        $this->assertSame(0, $entry->lines->whereIn('chart_of_account_id', [
            $this->accountId('1010'), $this->accountId('1020'),
        ])->count());

        $advance->refresh();
        $payable->refresh();
        $this->assertSame(4_000, $advance->allocated_minor);
        $this->assertSame(0, $advance->availableMinor());
        $this->assertSame(4_000, $payable->settled_minor);
        $this->assertSame('partially_settled', $payable->status->value);
    }

    public function test_allocation_cannot_exceed_available_advance_or_outstanding_payable(): void
    {
        $supplier = $this->makeSupplier();
        $advance = SupplierAdvance::query()->create([
            'supplier_id' => $supplier->id, 'currency' => 'AMD',
            'advanced_minor' => 3_000, 'allocated_minor' => 0, 'status' => 'active', 'version' => 1,
        ]);
        $payable = $this->makePayable($supplier, obligated: 1_500);

        // Ask 5_000; capped at min(5000, 3000 available, 1500 outstanding) = 1500.
        $this->ledger()->allocateAdvance($advance, $payable, amountMinor: 5_000, actor: $this->admin());

        $advance->refresh();
        $payable->refresh();
        $this->assertSame(1_500, $advance->allocated_minor);
        $this->assertSame(1_500, $payable->settled_minor);
        $this->assertSame('settled', $payable->status->value);
    }

    // ── §16 supplier return posting (invoiced vs uninvoiced) ────────────────

    public function test_uninvoiced_return_reduces_grni_and_inventory(): void
    {
        $supplier = $this->makeSupplier();
        $receipt = $this->makeReceipt(costMinor: 4_000, supplier: $supplier);
        $this->ledger()->onGoodsReceiptPosted($receipt, 4_000, $this->admin());
        $return = $this->makeReturn($supplier, $receipt);

        $this->ledger()->onReturnIssued($return, costMinor: 1_500, isInvoiced: false, actor: $this->admin());

        $entry = $this->entry('sreturn:'.$return->id.':cost:1500:uninv');
        $this->assertLine($entry, PostingDirection::Debit, '2020', 1_500); // GRNI
        $this->assertLine($entry, PostingDirection::Credit, '1210', 1_500); // inventory

        $this->assertSame(1, GrniBalance::query()->where('goods_receipt_id', $receipt->id)->count());
        $this->assertSame(1_500, GrniBalance::query()->where('goods_receipt_id', $receipt->id)->value('returned_minor'));
    }

    public function test_invoiced_return_reduces_payable_instead_of_grni(): void
    {
        $supplier = $this->makeSupplier();
        $receipt = $this->makeReceipt(costMinor: 5_000, supplier: $supplier);
        $this->ledger()->onGoodsReceiptPosted($receipt, 5_000, $this->admin());
        $invoice = $this->makeInvoice($supplier, total: 5_000, grniApplied: 5_000, purchaseOrderId: $receipt->purchase_order_id);
        $this->ledger()->onInvoiceRecognized($invoice, 5_000, 0, $this->admin());

        $return = $this->makeReturn($supplier, $receipt);
        $this->ledger()->onReturnIssued($return, costMinor: 2_000, isInvoiced: true, actor: $this->admin());

        $entry = $this->entry('sreturn:'.$return->id.':cost:2000:inv');
        $this->assertLine($entry, PostingDirection::Debit, '2010', 2_000);
        $this->assertLine($entry, PostingDirection::Credit, '1210', 2_000);
    }

    // ── §23 / §24 admin visibility ───────────────────────────────────────────

    public function test_admin_can_list_supplier_invoices_and_payables(): void
    {
        $supplier = $this->makeSupplier();
        $invoice = $this->makeInvoice($supplier, total: 9_000, grniApplied: 9_000);

        $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/finance/supplier-invoices')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.invoiceNumber', $invoice->invoice_number);

        $this->actingAs($this->admin())
            ->getJson("/api/v1/admin/finance/supplier-invoices/{$invoice->id}")
            ->assertOk()
            ->assertJsonStructure(['id', 'invoiceNumber', 'totalMinor', 'status']);
    }

    public function test_supplier_finance_surface_denies_non_finance_roles(): void
    {
        $this->actingAs($this->makeUser('manager'))
            ->getJson('/api/v1/admin/finance/supplier-invoices')->assertForbidden();
        $this->actingAs($this->makeUser('customer'))
            ->getJson('/api/v1/admin/finance/supplier-payables')->assertForbidden();
        $this->actingAs($this->makeUser('customer'))
            ->getJson('/api/v1/admin/finance/supplier-grni')->assertForbidden();
    }

    // ── helpers ───────────────────────────────────────────────────────────────

    private function ledger(): SupplierLedger
    {
        return app(SupplierLedger::class);
    }

    private function entry(string $sourceEventId): FinancialJournalEntry
    {
        $job = FinancialPostingJob::query()->where('source_event_id', $sourceEventId)->sole();
        $this->assertSame(PostingJobStatus::Posted, $job->status, "job {$sourceEventId} not posted: {$job->last_error}");

        return FinancialJournalEntry::query()->with(['lines.account'])->findOrFail($job->journal_entry_id);
    }

    private function accountId(string $code): int
    {
        return (int) ChartOfAccount::query()->where('code', $code)->value('id');
    }

    private function makeSupplier(): Supplier
    {
        $name = 'ACME-'.uniqid();

        return Supplier::query()->create([
            'name' => $name,
            'name_key' => mb_strtolower($name),
            'default_currency' => 'AMD',
            'is_active' => true,
        ]);
    }

    private function makeWarehouse(): Warehouse
    {
        return Warehouse::query()->create([
            'code' => 'WH-'.uniqid(),
            'name' => 'Test WH',
            'is_active' => true,
        ]);
    }

    private function makeProduct(): Product
    {
        $sku = 'LX-ACCT-'.uniqid();

        return Product::query()->create([
            'sku' => $sku,
            'slug' => strtolower($sku),
            'base_price_minor' => 1_000,
            'currency' => 'AMD',
            'status' => ProductStatus::Draft,
        ]);
    }

    private function makeReceipt(int $costMinor, ?Supplier $supplier = null): GoodsReceipt
    {
        $supplier ??= $this->makeSupplier();
        $warehouse = $this->makeWarehouse();
        $product = $this->makeProduct();

        $po = PurchaseOrder::query()->create([
            'po_number' => 'PO-'.uniqid(),
            'supplier_id' => $supplier->id,
            'warehouse_id' => $warehouse->id,
            'status' => PurchaseOrderStatus::Approved,
            'order_date' => now()->toDateString(),
            'currency' => 'AMD',
            'subtotal_minor' => $costMinor,
            'total_minor' => $costMinor,
            'created_by' => $this->admin()->id,
        ]);

        $item = PurchaseOrderItem::query()->create([
            'purchase_order_id' => $po->id,
            'sellable_type' => 'product',
            'sellable_id' => $product->id,
            'product_id' => $product->id,
            'qty_ordered' => number_format(1, 3, '.', ''),
            'qty_received' => number_format(1, 3, '.', ''),
            'unit_price_minor' => $costMinor,
            'line_total_minor' => $costMinor,
        ]);

        $receipt = GoodsReceipt::query()->create([
            'receipt_number' => 'GR-'.uniqid(),
            'purchase_order_id' => $po->id,
            'warehouse_id' => $warehouse->id,
            'status' => GoodsReceiptStatus::Posted,
            'received_at' => now(),
            'received_by' => $this->admin()->id,
        ]);

        GoodsReceiptItem::query()->create([
            'goods_receipt_id' => $receipt->id,
            'purchase_order_item_id' => $item->id,
            'sellable_type' => 'product',
            'sellable_id' => $product->id,
            'qty_received' => number_format(1, 3, '.', ''),
            'qty_accepted' => number_format(1, 3, '.', ''),
            'qty_rejected' => number_format(0, 3, '.', ''),
            'unit_cost_minor' => $costMinor,
        ]);

        return $receipt->load('items.purchaseOrderItem')->load('purchaseOrder');
    }

    private function makeInvoice(
        Supplier $supplier,
        int $total,
        int $grniApplied,
        ?int $purchaseOrderId = null,
    ): SupplierInvoice {
        $invoice = SupplierInvoice::query()->create([
            'invoice_number' => 'INV-'.uniqid(),
            'supplier_id' => $supplier->id,
            'purchase_order_id' => $purchaseOrderId,
            'currency' => 'AMD',
            'invoice_date' => now()->toDateString(),
            'subtotal_minor' => $total,
            'tax_minor' => 0,
            'total_minor' => $total,
            'status' => SupplierInvoiceStatus::Approved,
            'version' => 1,
        ]);

        SupplierInvoiceLine::query()->create([
            'supplier_invoice_id' => $invoice->id,
            'sellable_type' => 'product',
            'sellable_id' => 1,
            'quantity' => number_format(1, 3, '.', ''),
            'unit_price_minor' => $total,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'line_total_minor' => $total,
            'grni_applied_minor' => $grniApplied,
        ]);

        return $invoice->load('lines');
    }

    private function makePayable(Supplier $supplier, int $obligated): SupplierPayable
    {
        $invoice = $this->makeInvoice($supplier, total: $obligated, grniApplied: $obligated);

        return SupplierPayable::query()->create([
            'supplier_invoice_id' => $invoice->id,
            'supplier_id' => $supplier->id,
            'currency' => 'AMD',
            'obligated_minor' => $obligated,
            'settled_minor' => 0,
            'status' => 'open',
            'version' => 1,
        ]);
    }

    private function makePayment(Supplier $supplier, int $amount, string $method): SupplierPayment
    {
        return SupplierPayment::query()->create([
            'payment_number' => 'SP-'.uniqid(),
            'supplier_id' => $supplier->id,
            'currency' => 'AMD',
            'amount_minor' => $amount,
            'method_code' => $method,
            'payment_date' => now()->toDateString(),
            'status' => SupplierPaymentStatus::Confirmed,
            'version' => 1,
        ]);
    }

    private function makeReturn(Supplier $supplier, GoodsReceipt $receipt): SupplierReturn
    {
        return SupplierReturn::query()->create([
            'return_number' => 'SR-'.uniqid(),
            'supplier_id' => $supplier->id,
            'warehouse_id' => $receipt->warehouse_id,
            'goods_receipt_id' => $receipt->id,
            'status' => SupplierReturnStatus::Issued,
            'issued_by' => $this->admin()->id,
            'issued_at' => now(),
        ]);
    }

    private function assertLine(FinancialJournalEntry $entry, PostingDirection $direction, string $accountCode, int $amountMinor): void
    {
        $match = $entry->lines->first(fn ($l) => $l->direction === $direction && $l->account?->code === $accountCode);

        $this->assertNotNull($match, "Expected {$direction->value} line on account {$accountCode}.");
        $this->assertSame($amountMinor, (int) $match->amount_minor);
    }

    private function admin(): User
    {
        return $this->makeUser('admin');
    }

    private function makeUser(string $roleName): User
    {
        $user = User::query()->create([
            'name' => ucfirst($roleName).' User',
            'email' => $roleName.'-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        if ($roleName !== 'customer') {
            $user->roles()->attach(Role::query()->where('name', $roleName)->firstOrFail()->id);
        }

        return $user->refresh();
    }
}
