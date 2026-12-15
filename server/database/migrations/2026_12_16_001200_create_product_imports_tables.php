<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Catalog §19 — persistent product import tracking.
 *
 * A ProductImport is the resumable job record: format, mode
 * (create|update|upsert), column mapping, and progress counters. Each parsed
 * source row is persisted as a ProductImportRow so retries are idempotent and
 * row-level errors are reportable without re-reading the uploaded file.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('product_imports', function (Blueprint $table): void {
            $table->id();
            $table->string('filename');
            $table->string('format', 8);                         // csv | json
            $table->string('mode', 12)->default('create');       // create | update | upsert
            $table->string('status', 16)->default('pending');    // pending|processing|completed|failed
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('processed_rows')->default(0);
            $table->unsignedInteger('created_rows')->default(0);
            $table->unsignedInteger('updated_rows')->default(0);
            $table->unsignedInteger('failed_rows')->default(0);
            $table->json('column_map')->nullable();              // source column -> target field
            $table->string('disk', 24)->default('private');      // where the uploaded file lives
            $table->string('stored_path')->nullable();
            $table->json('summary')->nullable();                 // final report / top-level errors
            $table->foreignId('initiated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('started_at')->nullable();
            $table->timestampTz('finished_at')->nullable();
            $table->timestampsTz();

            $table->index('status', 'product_imports_status_index');
        });

        Schema::create('product_import_rows', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_import_id')->constrained('product_imports')->cascadeOnDelete();
            $table->unsignedInteger('row_number');
            $table->string('sku', 90)->nullable();               // fast duplicate/existing lookup
            $table->json('payload');                             // normalized mapped row
            $table->string('status', 12)->default('pending');    // pending|created|updated|skipped|failed
            $table->json('errors')->nullable();                  // row-level validation errors
            $table->foreignId('product_id')->nullable()->constrained('products')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['product_import_id', 'row_number'], 'product_import_rows_unique');
            $table->index('sku', 'product_import_rows_sku_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('product_import_rows');
        Schema::dropIfExists('product_imports');
    }
};
