<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Wishlist favourites (V10 §2).
 *
 * `owner_key` is the client-owned scope the storefront already uses:
 * `guest:{visitorId}` for device-local lists and `user:{userId}` for account
 * lists. The unique pair keeps a toggle idempotent, and the product FK makes
 * sure a favourite always points at a real catalog record.
 *
 * Guarded because the table already exists in long-lived local databases; on a
 * fresh install this migration creates it with the identical shape.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('wishlist_items')) {
            return;
        }

        Schema::create('wishlist_items', function (Blueprint $table): void {
            $table->id();
            $table->string('owner_key', 100);
            $table->unsignedBigInteger('product_id');
            $table->timestamps();

            $table->unique(['owner_key', 'product_id']);
            $table->index('owner_key');
            $table->foreign('product_id')->references('id')->on('products');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('wishlist_items');
    }
};
