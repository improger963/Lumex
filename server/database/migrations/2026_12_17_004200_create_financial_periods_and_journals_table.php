<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V8 Finance §34 + §09 — Financial periods and journals.
 *
 * FinancialPeriod governs the open/closing/closed lifecycle that the
 * FinanceEngine enforces before any posting (§34). Business DATE boundaries use
 * Asia/Yerevan semantics (config('lumex.business_timezone')); authoritative
 * timestamps (opened/closed) stay UTC. FinancialJournal is the container (§09);
 * the platform ships a single default General Journal but the table allows more.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('financial_periods', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 24)->unique();           // e.g. 2026-12
            $table->string('name', 120);
            $table->date('starts_at');                      // inclusive business date
            $table->date('ends_at');                        // inclusive business date
            $table->string('status', 16)->default('open');  // open|closing|closed (§34)
            $table->timestampTz('closed_at')->nullable();
            $table->foreignId('closed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('reopened_at')->nullable();
            $table->foreignId('reopened_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('notes')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();

            $table->index(['status', 'starts_at'], 'financial_periods_status_index');
        });

        Schema::create('financial_journals', function (Blueprint $table): void {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('code', 40)->unique();
            $table->json('name_en');
            $table->json('name_hy');
            $table->json('name_ru');
            $table->boolean('is_active')->default(true);
            $table->unsignedInteger('version')->default(1);
            $table->timestampsTz();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('financial_journals');
        Schema::dropIfExists('financial_periods');
    }
};
