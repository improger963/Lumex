<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Procurement §16 / §17 / §18 — purchase orders, goods receipts and the
 * inventory side of supplier returns.
 *
 * All monetary columns are integer minor units in the PO currency; the FX
 * rate is snapshotted at approval so later rate moves never rewrite an
 * approved commercial document (§16). No payments or accounting entries are
 * produced here — finance integration is a later phase (§16 / §18).
 *
 * Receipts are identified by a unique receipt number plus an optional client
 * idempotency key, so a double-submitted goods receipt cannot post twice
 * (§17). Returns reference the original receipt line where known, keeping the
 * audit trail finance will need later (§18).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('purchase_orders', function (Blueprint $table): void {
            $table->id();
            $table->string('po_number', 40)->unique();            // PO-YYYYMM-#### sequence-derived
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete(); // destination
            $table->string('status', 24)->default('draft');       // App\Enums\PurchaseOrderStatus
            $table->date('order_date');
            $table->date('expected_date')->nullable();
            $table->string('currency', 3)->default('AMD');
            $table->decimal('exchange_rate', 12, 6)->nullable();  // snapshot at approval (§16)
            $table->bigInteger('subtotal_minor')->default(0);
            $table->bigInteger('discount_minor')->default(0);
            $table->bigInteger('tax_minor')->default(0);
            $table->bigInteger('shipping_minor')->default(0);
            $table->bigInteger('total_minor')->default(0);
            $table->text('notes')->nullable();
            $table->string('cancellation_reason')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('approved_at')->nullable();
            $table->timestampTz('ordered_at')->nullable();
            $table->timestampTz('received_at')->nullable();
            $table->timestampTz('closed_at')->nullable();
            $table->timestampTz('cancelled_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index(['status', 'order_date'], 'purchase_orders_status_index');
            $table->index('supplier_id', 'purchase_orders_supplier_index');
        });

        Schema::create('purchase_order_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('purchase_order_id')->constrained('purchase_orders')->cascadeOnDelete();
            $table->foreignId('supplier_product_id')->nullable()->constrained('supplier_products')->nullOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->decimal('qty_ordered', 14, 3);
            $table->decimal('qty_received', 14, 3)->default(0);   // updated by receipts only (§17)
            $table->bigInteger('unit_price_minor');               // approved commercial snapshot (§16)
            $table->bigInteger('discount_minor')->default(0);
            $table->decimal('tax_rate', 5, 2)->nullable();        // applied percentage where used
            $table->bigInteger('line_total_minor');               // qty*price - discount (+tax tracked at header)
            $table->timestampsTz();

            $table->unique(['purchase_order_id', 'sellable_type', 'sellable_id'], 'purchase_order_items_unique');
        });

        Schema::create('goods_receipts', function (Blueprint $table): void {
            $table->id();
            $table->string('receipt_number', 40)->unique();       // GR-YYYYMMDD-####
            $table->foreignId('purchase_order_id')->constrained('purchase_orders')->restrictOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->string('status', 16)->default('posted');      // posted | cancelled (§17)
            $table->string('supplier_delivery_ref')->nullable();  // supplier-side delivery note
            $table->timestampTz('received_at');
            $table->foreignId('received_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->string('idempotency_key')->nullable()->unique();
            $table->foreignId('cancelled_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('cancelled_at')->nullable();
            $table->timestampsTz();

            $table->index(['purchase_order_id', 'status'], 'goods_receipts_po_index');
        });

        Schema::create('goods_receipt_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('goods_receipt_id')->constrained('goods_receipts')->cascadeOnDelete();
            $table->foreignId('purchase_order_item_id')->constrained('purchase_order_items')->restrictOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->decimal('qty_received', 14, 3);
            $table->decimal('qty_accepted', 14, 3);               // only accepted goods move stock (§17)
            $table->decimal('qty_rejected', 14, 3)->default(0);
            $table->bigInteger('unit_cost_minor');                // cost snapshot from the approved PO
            $table->string('rejection_reason')->nullable();
            $table->timestampsTz();

            $table->index('purchase_order_item_id', 'goods_receipt_items_po_item_index');
        });

        Schema::create('supplier_returns', function (Blueprint $table): void {
            $table->id();
            $table->string('return_number', 40)->unique();        // SR-YYYYMMDD-####
            $table->foreignId('supplier_id')->constrained('suppliers')->restrictOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->foreignId('goods_receipt_id')->nullable()->constrained('goods_receipts')->nullOnDelete(); // original receipt ref
            $table->string('status', 16)->default('issued');      // issued | cancelled (§18)
            $table->text('reason')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('issued_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('issued_at');
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampsTz();

            $table->index(['supplier_id', 'status'], 'supplier_returns_supplier_index');
        });

        Schema::create('supplier_return_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('supplier_return_id')->constrained('supplier_returns')->cascadeOnDelete();
            $table->foreignId('goods_receipt_item_id')->nullable()->constrained('goods_receipt_items')->nullOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->decimal('quantity', 14, 3);                   // capped by eligible received qty (§18)
            $table->string('reason', 64)->nullable();
            $table->timestampsTz();

            $table->index('goods_receipt_item_id', 'supplier_return_items_receipt_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('supplier_return_items');
        Schema::dropIfExists('supplier_returns');
        Schema::dropIfExists('goods_receipt_items');
        Schema::dropIfExists('goods_receipts');
        Schema::dropIfExists('purchase_order_items');
        Schema::dropIfExists('purchase_orders');
    }
};
