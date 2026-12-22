<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for the Phase 02 simplified stock surface. The
 * warehouse console, transfers, counts, imports and manual reservations were
 * retired together with warehouse management; what remains is the single
 * logical balance (InventoryEngine is the only stock writer), authorized
 * adjustments with idempotent replay, the per-sellable picture and the
 * movement ledger — plus the placement guard that keeps orders from
 * overselling a balance that does not exist. Reuses the shared harness
 * (SQLite in-memory, array cache, null broadcast, sync queue) and drives the
 * real HTTP stack so the guarantees are asserted exactly as the admin SPA
 * observes them.
 */
final class InventoryContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_adjustment_writes_movement_and_authoritative_balance(): void
    {
        $admin = $this->makeAdmin();
        $productId = $this->publishProduct($admin, 'LX-INV-1');

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => 12,
        ])->assertCreated()->assertJsonPath('replayed', false)
            ->assertJsonPath('movement.onHandAfter', 12);

        // The picture is derived server-side from the single logical balance.
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('sku', 'LX-INV-1')
            ->assertJsonPath('sellableType', 'product')
            ->assertJsonPath('sellableId', (string) $productId)
            ->assertJsonPath('totals.onHand', 12)
            ->assertJsonPath('totals.reserved', 0)
            ->assertJsonPath('totals.available', 12);
    }

    public function test_unknown_sku_picture_reports_zero_balances(): void
    {
        $admin = $this->makeAdmin();
        $productId = $this->publishProduct($admin, 'LX-INV-0');

        // A sellable without any adjustment has an empty picture, not an error.
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 0)
            ->assertJsonPath('totals.reserved', 0)
            ->assertJsonPath('totals.available', 0)
            ->assertJsonPath('version', null);
    }

    public function test_adjustment_replays_on_same_idempotency_key(): void
    {
        $admin = $this->makeAdmin();
        $productId = $this->publishProduct($admin, 'LX-INV-2');

        $body = [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'restock',
            'quantity' => 5,
            'idempotencyKey' => 'op-abc-123',
        ];

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', $body)
            ->assertCreated()->assertJsonPath('replayed', false);
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', $body)
            ->assertOk()->assertJsonPath('replayed', true);

        // Replay must not double-post: balance stays at the first write's result.
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 5);
    }

    public function test_negative_adjustment_cannot_oversell_reserved_stock(): void
    {
        $admin = $this->makeAdmin();
        $productId = $this->publishProduct($admin, 'LX-INV-3');
        $this->adjust($admin, $productId, 10);

        // Reserve 4 units through a real order (§05 lifecycle fence below).
        $customer = $this->makeUser('buyer-inv3@'.uniqid().'example.com', 'customer');
        $this->placeOrderFor($customer, $productId, 4);

        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 10)
            ->assertJsonPath('totals.reserved', 4)
            ->assertJsonPath('totals.available', 6);

        // The engine never drops below the reserved floor: a 6-unit write-off
        // is refused, only what stays above reserved is writable.
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'damaged',
            'quantity' => -7,
        ])->assertStatus(409)->assertJsonPath('code', 'INSUFFICIENT_STOCK');

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'damaged',
            'quantity' => -6,
        ])->assertCreated()->assertJsonPath('movement.onHandAfter', 4);
    }

    public function test_movements_ledger_filters_by_product(): void
    {
        $admin = $this->makeAdmin();
        $productId = $this->publishProduct($admin, 'LX-INV-4');
        $otherId = $this->publishProduct($admin, 'LX-INV-5');

        $this->adjust($admin, $productId, 3);
        $this->adjust($admin, $otherId, 8);

        $this->actingAs($admin)->getJson('/api/v1/admin/inventory/movements?productId='.$productId)
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.sku', 'LX-INV-4')
            ->assertJsonPath('items.0.onHandAfter', 3);

        $this->actingAs($admin)->getJson('/api/v1/admin/inventory/movements?sellableType=product&sellableId='.$otherId)
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.sku', 'LX-INV-5');
    }

    public function test_placement_fences_stock_and_cancellation_releases_it(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-inv6@'.uniqid().'example.com', 'customer');
        $productId = $this->publishProduct($admin, 'LX-INV-6');
        $this->adjust($admin, $productId, 5);

        // Overselling is refused at placement: the guard sees no coverable
        // available quantity and never creates a reservation row.
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 9,
        ])->assertCreated();

        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'inv-oos-0001',
            'confirmed' => true,
        ])->assertStatus(409)->assertJsonPath('code', 'OUT_OF_STOCK');

        // Nothing was reserved or sold by the refused attempt.
        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 5)
            ->assertJsonPath('totals.reserved', 0);

        // The same cart line cannot become coverable; clear the cart and add
        // a quantity the balance actually covers.
        $this->actingAs($customer)->deleteJson('/api/v1/cart')->assertOk();
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 2,
        ])->assertCreated();

        // A coverable quantity places cleanly, reserves once and cancels back.
        $placed = $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'inv-oos-0002',
            'confirmed' => true,
        ])->assertCreated()->assertJsonPath('order.status', 'pending');

        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.reserved', 2);

        $this->actingAs($customer)->postJson('/api/v1/account/orders/'.$placed->json('order.id').'/cancel', [
            'reasonCode' => 'changed_mind',
        ])->assertOk()->assertJsonPath('restocked', true);

        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 5)
            ->assertJsonPath('totals.reserved', 0)
            ->assertJsonPath('totals.available', 5);
    }

    public function test_retired_warehouse_and_procurement_endpoints_are_gone(): void
    {
        $admin = $this->makeAdmin();

        foreach ([
            '/api/v1/admin/warehouses',
            '/api/v1/admin/inventory/transfers',
            '/api/v1/admin/inventory/counts',
            '/api/v1/admin/inventory/reservations',
            '/api/v1/admin/inventory/planning',
            '/api/v1/admin/inventory/low-stock',
            '/api/v1/admin/suppliers',
            '/api/v1/admin/purchase-orders',
            '/api/v1/admin/goods-receipts',
            '/api/v1/admin/supplier-returns',
        ] as $path) {
            $this->actingAs($admin)->getJson($path)->assertNotFound();
        }
    }

    public function test_inventory_surface_requires_permission(): void
    {
        $productId = 1;

        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertUnauthorized();

        $customer = $this->makeUser('cust-inv@example.com', 'customer');
        $this->actingAs($customer)->getJson("/api/v1/admin/inventory/product:{$productId}")->assertForbidden();
        $this->actingAs($customer)->postJson('/api/v1/admin/inventory/adjustments', [])->assertForbidden();
    }

    /* ------------------------------------------------------------------ */

    private function adjust(User $admin, int $productId, float $quantity): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $quantity,
        ])->assertCreated();
    }

    /**
     * Cart + checkout through to placement for an authenticated customer,
     * so reservation behaviour is exercised through the real pipeline.
     */
    private function placeOrderFor(User $customer, int $productId, int $quantity): void
    {
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => $quantity,
        ])->assertCreated();

        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'inv-place-'.uniqid(),
            'confirmed' => true,
        ])->assertCreated();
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
            'price' => 1000,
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
