<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The guest-identity check (audit D10) asks whether an `orders.visitor_id` is
 * already known to the server before it hands the bell's guest binding to a
 * browser. The column had no index, so that question was a full table scan on
 * every guest checkout. The index is additive and changes no data.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $t): void {
            $t->index('visitor_id', 'orders_visitor_idx');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $t): void {
            $t->dropIndex('orders_visitor_idx');
        });
    }
};