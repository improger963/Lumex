<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8.2.3 — Supplier financial tables.
 *
 * All amounts are integer minor units in the documented transaction currency.
 * Additive only: no existing procurement tables are altered.
 *
 * supplier_grni_balances   – GRNI liability per accepted goods receipt (§05/§06)
 * supplier_invoices        – operational supplier invoice header (§07/§09)
 * supplier_invoice_lines   – invoice line items (§07/§08)
 * supplier_payables        – recognized financial obligation per invoice (§11)
 * supplier_payments        – payment document (§12/§13)
 * supplier_payment_allocations – payment-to-payable allocation (§14)
 * supplier_advances        – per-supplier advance balance (§15)
 * supplier_credits         – supplier credit / return credit (§17)
 */
return new class extends Migration
{
    public function up(): void
    {
        // §05 / §06 — GRNI liability per goods receipt.
        Schema::create('supplier_grni_balances', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('goods_receipt_id')->unique()->constrained('goods_receipts')->restrictOnDelete();
            $table->foreignId('purchase_order_id')->constrained('purchase_orders')->restrictOnDelete();
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->unsignedBigInteger('received_minor')->default(0);   // total accepted cost at receipt time
            $table->unsignedBigInteger('invoiced_minor')->default(0);   // cumulative invoiced against this receipt
            $table->unsignedBigInteger('returned_minor')->default(0);   // value reversed by supplier returns
            $table->string('status', 24)->default('open');              // App\Enums\GrniStatus
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['supplier_id', 'status'], 'grni_supplier_index');
        });

        // §07 / §09 — supplier invoice header.
        Schema::create('supplier_invoices', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('invoice_number', 80);                       // supplier's own invoice ref
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->foreignId('purchase_order_id')->nullable()->constrained('purchase_orders')->nullOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->date('invoice_date');
            $table->date('due_date')->nullable();
            $table->unsignedBigInteger('subtotal_minor')->default(0);   // lines before tax
            $table->unsignedBigInteger('discount_minor')->default(0);
            $table->unsignedBigInteger('tax_minor')->default(0);
            $table->unsignedBigInteger('additional_charges_minor')->default(0);
            $table->unsignedBigInteger('total_minor')->default(0);      // all-in inclusive
            $table->string('status', 24)->default('draft');             // App\Enums\SupplierInvoiceStatus
            $table->text('notes')->nullable();
            $table->string('reference_document')->nullable();           // file ref / URI for scanned invoice
            $table->json('match_result')->nullable();                   // discrepancy report from §08
            $table->string('idempotency_key')->nullable()->unique();
            $table->foreignId('submitted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('submitted_at')->nullable();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->timestampTz('recognized_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['supplier_id', 'invoice_number', 'currency'], 'invoices_supplier_number_unique');
            $table->index(['supplier_id', 'status'], 'invoices_supplier_index');
            $table->index(['purchase_order_id', 'status'], 'invoices_po_index');
        });

        // §07 / §08 — supplier invoice lines.
        Schema::create('supplier_invoice_lines', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('supplier_invoice_id')->constrained('supplier_invoices')->cascadeOnDelete();
            $table->foreignId('goods_receipt_item_id')->nullable()->constrained('goods_receipt_items')->nullOnDelete();
            $table->foreignId('purchase_order_item_id')->nullable()->constrained('purchase_order_items')->nullOnDelete();
            $table->string('sellable_type', 12)->nullable();
            $table->unsignedBigInteger('sellable_id')->nullable();
            $table->decimal('quantity', 14, 3);
            $table->unsignedBigInteger('unit_price_minor');             // invoiced unit price
            $table->unsignedBigInteger('discount_minor')->default(0);
            $table->unsignedBigInteger('tax_minor')->default(0);
            $table->unsignedBigInteger('line_total_minor');             // qty*price - discount + tax
            $table->unsignedBigInteger('grni_applied_minor')->default(0); // how much of this line was GRNI-matched
            $table->timestampsTz();

            $table->index('supplier_invoice_id', 'invoice_lines_invoice_index');
            $table->index('goods_receipt_item_id', 'invoice_lines_gr_item_index');
        });

        // §11 — one payable per recognized invoice.
        Schema::create('supplier_payables', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('supplier_invoice_id')->unique()->constrained('supplier_invoices')->restrictOnDelete();
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->unsignedBigInteger('obligated_minor')->default(0);   // original invoice total
            $table->unsignedBigInteger('settled_minor')->default(0);     // cumulative settled via allocations
            $table->date('due_date')->nullable();
            $table->string('status', 24)->default('open');               // App\Enums\SupplierPayableStatus
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['supplier_id', 'status'], 'payables_supplier_index');
            $table->index('due_date', 'payables_due_index');
        });

        // §12 / §13 — supplier payment document.
        Schema::create('supplier_payments', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('payment_number', 60)->unique();             // SP-YYYYMM-####
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->unsignedBigInteger('amount_minor');
            $table->string('method_code', 40)->default('bank_transfer'); // bank_transfer | cash
            $table->foreignId('settlement_account_id')->nullable()->constrained('financial_accounts')->nullOnDelete();
            $table->string('reference', 180)->nullable();               // bank transaction ref / cheque number
            $table->string('supporting_document')->nullable();          // file path
            $table->date('payment_date')->nullable();
            $table->string('status', 24)->default('draft');             // App\Enums\SupplierPaymentStatus
            $table->text('notes')->nullable();
            $table->string('idempotency_key')->nullable()->unique();
            $table->foreignId('confirmed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('confirmed_at')->nullable();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('cancelled_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['supplier_id', 'status'], 'payments_supplier_index');
        });

        // §14 — payment-to-payable allocations.
        Schema::create('supplier_payment_allocations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('supplier_payment_id')->constrained('supplier_payments')->cascadeOnDelete();
            $table->foreignId('supplier_payable_id')->constrained('supplier_payables')->restrictOnDelete();
            $table->unsignedBigInteger('allocated_minor');
            $table->string('source_event_id')->nullable()->unique();    // idempotency guard
            $table->timestampsTz();

            $table->unique(['supplier_payment_id', 'supplier_payable_id'], 'payment_allocations_unique');
            $table->index('supplier_payable_id', 'payment_allocations_payable_index');
        });

        // §15 — per-supplier advance balance.
        Schema::create('supplier_advances', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->unsignedBigInteger('advanced_minor')->default(0);    // total advances paid
            $table->unsignedBigInteger('allocated_minor')->default(0);  // total allocated against payables
            $table->string('status', 24)->default('active');
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['supplier_id', 'currency'], 'advances_supplier_currency_unique');
        });

        // §17 — supplier credit records.
        Schema::create('supplier_credits', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('credit_number', 60)->unique();              // SC-YYYYMM-####
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->foreignId('supplier_return_id')->nullable()->constrained('supplier_returns')->nullOnDelete();
            $table->foreignId('supplier_invoice_id')->nullable()->constrained('supplier_invoices')->nullOnDelete();
            $table->char('currency', 3)->default('AMD');
            $table->unsignedBigInteger('amount_minor');                 // original credit value
            $table->unsignedBigInteger('allocated_minor')->default(0);  // cumulative applied
            $table->string('status', 24)->default('issued');            // App\Enums\SupplierCreditStatus
            $table->text('notes')->nullable();
            $table->string('idempotency_key')->nullable()->unique();
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('issued_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['supplier_id', 'status'], 'credits_supplier_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_credits');
        Schema::dropIfExists('supplier_advances');
        Schema::dropIfExists('supplier_payment_allocations');
        Schema::dropIfExists('supplier_payments');
        Schema::dropIfExists('supplier_payables');
        Schema::dropIfExists('supplier_invoice_lines');
        Schema::dropIfExists('supplier_invoices');
        Schema::dropIfExists('supplier_grni_balances');
    }
};
