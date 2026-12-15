<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inventory §04 / §06 / §08 — balances, movement ledger, reservations,
 * adjustments.
 *
 * Sellable-item identity (§04): every inventory row addresses exactly one
 * unambiguous sellable item through the (sellable_type, sellable_id) pair —
 * 'product' for variant-less products, 'variant' for product variants. The
 * product_id / variant_id foreign keys are kept in lockstep by the inventory
 * engine so joins and referential integrity stay cheap; a product that owns
 * variants must never hold balances itself (engine-enforced, §04).
 *
 * Quantities are exact decimals (14,3): fractional where the unit allows it,
 * integer-only where the engine proves the unit indivisible (§07). Money is
 * always integer minor units. Available quantity is derived (on_hand -
 * reserved) in the model layer from locked rows — never stored, never
 * frontend-supplied (§06).
 *
 * The ledger is append-only (§08): no updated_at, correction happens through
 * compensating movements only. idempotency_key makes retried requests/jobs a
 * replay instead of a duplicate movement (§09).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('inventory_balances', function (Blueprint $table): void {
            $table->id();
            $table->string('sellable_type', 12);                 // product | variant
            $table->unsignedBigInteger('sellable_id');           // mirrors product_id / variant_id
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->decimal('on_hand_qty', 14, 3)->default(0);
            $table->decimal('reserved_qty', 14, 3)->default(0);
            $table->decimal('incoming_qty', 14, 3)->default(0);  // approved POs; never physical (§06)
            $table->decimal('reorder_qty', 14, 3)->nullable();   // replenishment threshold delta
            $table->decimal('min_stock_qty', 14, 3)->nullable();
            $table->decimal('max_stock_qty', 14, 3)->nullable();
            $table->bigInteger('avg_cost_minor')->nullable();     // moving weighted average (§19); NULL = unverified
            $table->string('currency', 3)->default('AMD');
            $table->timestampTz('cost_verified_at')->nullable();  // when the average was last confirmed
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->unique(['sellable_type', 'sellable_id', 'warehouse_id'], 'inventory_balances_sellable_unique');
            $table->index(['warehouse_id', 'sellable_type'], 'inventory_balances_warehouse_index');
            $table->index('product_id', 'inventory_balances_product_index');
        });

        Schema::create('inventory_movements', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->string('type', 32);                           // App\Enums\MovementType
            $table->boolean('is_physical')->default(true);        // physical stock vs reservation-only (§08)
            $table->decimal('quantity', 14, 3);                   // signed delta of the tracked column
            $table->decimal('on_hand_before', 14, 3);
            $table->decimal('on_hand_after', 14, 3);
            $table->decimal('reserved_before', 14, 3);
            $table->decimal('reserved_after', 14, 3);
            $table->bigInteger('unit_cost_minor')->nullable();    // cost snapshot for receipts (§19)
            $table->string('currency', 3)->nullable();            // cost currency, mirrors the movement's valuation
            $table->string('reference_type', 32)->nullable();     // transfer | count | receipt | return | adjustment …
            $table->string('reference_id', 64)->nullable();
            $table->string('reference_number')->nullable();       // human-readable document number
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('reason', 64)->nullable();
            $table->string('note')->nullable();
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampTz('created_at')->useCurrent();

            $table->index(['sellable_type', 'sellable_id', 'created_at'], 'inventory_movements_sellable_index');
            $table->index(['warehouse_id', 'created_at'], 'inventory_movements_warehouse_index');
            $table->index(['reference_type', 'reference_id'], 'inventory_movements_reference_index');
            $table->index('type', 'inventory_movements_type_index');
        });

        Schema::create('inventory_reservations', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->decimal('quantity', 14, 3);
            $table->string('status', 16)->default('active');     // App\Enums\ReservationStatus
            $table->string('reference_type', 32)->nullable();     // cart | order (future phases)
            $table->string('reference_id', 64)->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete(); // §10 ownership
            $table->timestampTz('expires_at')->nullable();
            $table->timestampTz('released_at')->nullable();
            $table->timestampTz('consumed_at')->nullable();
            $table->timestampTz('expired_at')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['status', 'expires_at'], 'inventory_reservations_expiry_index');
            $table->index(['sellable_type', 'sellable_id', 'status'], 'inventory_reservations_sellable_index');
            $table->index(['reference_type', 'reference_id'], 'inventory_reservations_reference_index');
        });

        Schema::create('inventory_adjustments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('warehouse_id')->constrained('warehouses')->restrictOnDelete();
            $table->string('sellable_type', 12);
            $table->unsignedBigInteger('sellable_id');
            $table->foreignId('product_id')->constrained('products')->restrictOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->restrictOnDelete();
            $table->decimal('delta_qty', 14, 3);                  // signed; applied through the engine
            $table->string('reason', 32);                         // App\Enums\AdjustmentReason (§11)
            $table->string('note')->nullable();
            $table->string('document_path')->nullable();          // optional supporting document
            $table->foreignUuid('movement_id')->nullable()->constrained('inventory_movements')->nullOnDelete();
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('idempotency_key')->nullable()->unique();
            $table->timestampsTz();

            $table->index(['warehouse_id', 'created_at'], 'inventory_adjustments_warehouse_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('inventory_adjustments');
        Schema::dropIfExists('inventory_reservations');
        Schema::dropIfExists('inventory_movements');
        Schema::dropIfExists('inventory_balances');
    }
};
