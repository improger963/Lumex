<?php

namespace Database\Seeders;

use App\Enums\PriceListType;
use App\Models\PriceList;
use Illuminate\Database\Seeder;

/**
 * Seeds the platform's default commercial scaffolding (Backend V5 §07 / §08).
 *
 * Creates the three baseline price lists — RETAIL (the store default that mirrors
 * base prices), WHOLESALE and VIP (mapped to the customer pricing groups) — only if
 * they do not already exist. Idempotent: re-running never duplicates or clobbers an
 * operator's edits. No price rows are invented (§06): the lists start empty and the
 * engine falls through to base prices until an authorized user populates them.
 */
final class PricingConfigSeeder extends Seeder
{
    public function run(): void
    {
        $blueprints = [
            ['code' => 'RETAIL', 'name' => 'Retail', 'type' => PriceListType::Retail, 'priority' => 100],
            ['code' => 'WHOLESALE', 'name' => 'Wholesale', 'type' => PriceListType::Wholesale, 'priority' => 50],
            ['code' => 'VIP', 'name' => 'VIP', 'type' => PriceListType::Vip, 'priority' => 40],
        ];

        foreach ($blueprints as $bp) {
            PriceList::query()->firstOrCreate(
                ['code' => $bp['code']],
                [
                    'name' => $bp['name'],
                    'type' => $bp['type'],
                    'currency' => config('lumex.pricing.currency', 'AMD'),
                    'priority' => $bp['priority'],
                    'is_active' => true,
                    'version' => 1,
                ],
            );
        }
    }
}
