<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Inventory §05 — warehouses.
 *
 * Warehouses are persistent operational locations, never fictional: rows are
 * created only by authorized staff through the admin API. Deletion is refused
 * while any inventory record references the warehouse (enforced by RESTRICT
 * foreign keys plus the DeleteWarehouse action guard), so history stays intact.
 * Exactly one warehouse may carry is_default; the action layer maintains that
 * invariant inside a transaction.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('warehouses', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 32)->unique();               // stable operational code (WH-…)
            $table->string('name', 180);                        // operator-provided display name
            $table->string('address')->nullable();              // verified physical address
            $table->string('phone', 40)->nullable();
            $table->string('email')->nullable();
            $table->boolean('is_active')->default(true);        // §05 safe deactivation
            $table->boolean('is_default')->default(false);      // selling/transfer default
            $table->text('notes')->nullable();                  // internal notes (never public)
            $table->unsignedInteger('version')->default(1);     // optimistic concurrency
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index('is_active', 'warehouses_active_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('warehouses');
    }
};
