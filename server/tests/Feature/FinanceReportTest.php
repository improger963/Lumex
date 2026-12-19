<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * End-to-end coverage for the admin profitability report (§4). The point is that
 * the report is derived from real orders and the owner's finance settings by the
 * server — the same authoritative engine the storefront finance section used to
 * run in the browser. Money crosses in major units; COGS comes from the reserved
 * balance cost, never from a fabricated figure.
 */
final class FinanceReportTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_the_report_projects_a_placed_order_from_real_ledger_data(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-FIN');
        $productId = $this->publishProduct($admin, 'LX-FIN-1');
        // Opening stock at a known unit cost so the reserved balance (and the
        // order item's frozen cost) carry a real COGS figure.
        $this->adjust($admin, $warehouseId, $productId, 10, 4000);

        // Place a real order through the manual-order pipeline so the report has
        // an order with items, a frozen cost and a tax figure to aggregate. The
        // session and fingerprint come from ONE quote so they describe the same cart.
        $quote = $this->quote($admin, $productId);
        $placed = $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual', [
            'items' => [['productId' => $productId, 'qty' => 2]],
            'customer' => ['name' => 'Aram Sargsyan', 'phone' => '+37491223344'],
            'source' => 'telephone',
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'Marshal 12', 'method' => 'yerevan_courier'],
            'payment' => 'cash_on_delivery',
            'session' => $quote->json('session'),
            'expectedQuoteFingerprint' => $quote->json('fingerprint'),
            'operationId' => 'fin-place-0001',
        ])->assertCreated();

        $orderId = (int) $placed->json('value.id');
        $orderTotal = (float) $placed->json('value.total');

        $report = $this->actingAs($admin)->getJson('/api/v1/admin/finance/reports/finance?period=30')
            ->assertOk()
            ->assertJsonStructure([
                'period', 'range', 'current', 'previous', 'orders', 'chart', 'dimensions',
                'alerts', 'monthlyPnl', 'vat', 'inventory', 'supplierList', 'cash',
                'freeShipping', 'bundles', 'settings', 'generatedAt',
                'current' => ['grossRevenue', 'netRevenue', 'cogs', 'contribution', 'netProfit', 'orders', 'netMarginPercent'],
            ]);

        // §4 — the placed order is recognized inside the window and its revenue
        // and COGS come from the real ledger, not a fabricated figure.
        $row = collect($report->json('orders'))->firstWhere('id', (string) $orderId);
        $this->assertNotNull($row, 'the placed order appears in the report rows');
        $this->assertEqualsWithDelta($orderTotal, (float) $row['revenue'], 0.011);
        $this->assertEqualsWithDelta(80.0, (float) $row['cogs'], 0.011, 'COGS = 2 units × 40.00 unit cost');
        $this->assertEquals(1, $report->json('current.orders'));
        $this->assertEqualsWithDelta($orderTotal, (float) $report->json('current.grossRevenue'), 0.011);
    }

    public function test_the_report_is_empty_but_well_formed_when_no_orders_exist(): void
    {
        $admin = $this->makeAdmin();

        $report = $this->actingAs($admin)->getJson('/api/v1/admin/finance/reports/finance?period=30')
            ->assertOk()
            ->assertJsonPath('current.orders', 0)
            ->assertJsonPath('current.grossRevenue', 0)
            ->assertJsonPath('current.netProfit', 0);

        // §4 — a metric with no source rows returns empty/zero, never invented.
        $this->assertSame([], $report->json('orders'));
        $this->assertIsArray($report->json('dimensions.product'));
        $this->assertIsArray($report->json('monthlyPnl'));
    }

    public function test_a_non_admin_cannot_read_the_profitability_report(): void
    {
        $customer = $this->makeUser('cust-'.uniqid().'@example.com', 'customer');

        $this->actingAs($customer)->getJson('/api/v1/admin/finance/reports/finance')
            ->assertForbidden();
    }

    public function test_the_markup_simulation_projects_from_real_order_lines(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-SIM');
        $productId = $this->publishProduct($admin, 'LX-SIM-1');
        $this->adjust($admin, $warehouseId, $productId, 10, 4000);

        $quote = $this->quote($admin, $productId);
        $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual', [
            'items' => [['productId' => $productId, 'qty' => 2]],
            'customer' => ['name' => 'Aram Sargsyan', 'phone' => '+37491223344'],
            'source' => 'telephone',
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'Marshal 12', 'method' => 'yerevan_courier'],
            'payment' => 'cash_on_delivery',
            'session' => $quote->json('session'),
            'expectedQuoteFingerprint' => $quote->json('fingerprint'),
            'operationId' => 'sim-place-0001',
        ])->assertCreated();

        // §4 — the what-if runs server-side over the real order lines, never a
        // browser engine, and never writes prices.
        $result = $this->actingAs($admin)->getJson('/api/v1/admin/finance/reports/finance/simulate?scope=all&markupDeltaPercent=10&period=30')
            ->assertOk()
            ->assertJsonStructure([
                'affectedLines', 'affectedProducts', 'currentRevenue', 'projectedRevenue',
                'revenueDelta', 'currentContribution', 'projectedContribution', 'contributionDelta',
                'currentBreakEvenOrders', 'projectedBreakEvenOrders',
                'currentNetMarginPercent', 'projectedNetMarginPercent',
            ]);

        $this->assertGreaterThanOrEqual(1, $result->json('affectedLines'), 'the placed line is in scope');
        $this->assertSame(1, $result->json('affectedProducts'));
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private function quote(User $admin, int $productId): TestResponse
    {
        return $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual/quote', [
            'items' => [['productId' => $productId, 'qty' => 2]],
            'customer' => ['name' => 'Aram Sargsyan', 'phone' => '+37491223344'],
            'source' => 'telephone',
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'Marshal 12', 'method' => 'yerevan_courier'],
            'payment' => 'cash_on_delivery',
        ])->assertOk();
    }

    private function createWarehouse(User $admin, string $code): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => $code,
            'name' => $code.' Warehouse',
            'isDefault' => true,
        ])->assertCreated()->json('id');
    }

    private function adjust(User $admin, int $warehouseId, int $productId, float $quantity, ?int $unitCost = null): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', array_filter([
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $quantity,
            'unitCost' => $unitCost,
        ], static fn ($v): bool => $v !== null))->assertCreated();
    }

    private function publishProduct(User $admin, string $sku): int
    {
        $categoryId = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/categories', [
            'name' => ['hy' => 'Cat', 'ru' => 'Cat'],
            'isPublished' => true,
        ])->assertCreated()->json('id');

        $id = (int) $this->actingAs($admin)->postJson('/api/v1/admin/catalog/products', [
            'sku' => $sku,
            'name' => ['hy' => "Product {$sku}", 'ru' => "Product {$sku}"],
            'price' => 10000,
            'categoryId' => $categoryId,
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    private function makeAdmin(): User
    {
        return $this->makeUser('admin-'.uniqid().'@example.com', 'admin');
    }

    private function makeUser(string $email, string $roleName): User
    {
        $user = User::query()->create([
            'name' => ucfirst($roleName).' User',
            'email' => $email,
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $user->roles()->attach(Role::query()->where('name', $roleName)->firstOrFail()->id);

        return $user->refresh();
    }
}
