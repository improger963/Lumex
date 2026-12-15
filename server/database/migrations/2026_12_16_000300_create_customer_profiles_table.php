<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Customer profile (identity §11).
 *
 * One row per customer account, holding private profile fields (name split,
 * preferred language, marketing preferences, arbitrary account preferences)
 * and B2B details (company name, Armenian accounting VAT / tax id).
 *
 * The profile is created lazily on first write so existing users keep
 * working without a backfill. Business identifiers (id, timestamps) live in
 * UTC; `preferred_language` is display metadata (never used for auth).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_profiles', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();

            $table->string('first_name', 96)->nullable();
            $table->string('last_name', 96)->nullable();
            $table->string('company_name')->nullable();
            $table->string('tax_id', 32)->nullable();

            $table->string('preferred_language', 5)->default('hy');
            $table->boolean('marketing_consent')->default(false);
            $table->json('notification_preferences')->nullable();
            $table->json('preferences')->nullable();

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_profiles');
    }
};
