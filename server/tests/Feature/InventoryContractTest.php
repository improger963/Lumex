<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V4 inventory, warehouses, transfers and counts
 * (spec §08–§13 / §22). Reuses the V3 harness (SQLite in-memory, array cache, null
 * broadcast, sync queue) and drives the real HTTP stack so the enforced guarantees
 * are asserted exactly as the admin SPA observes them: the engine is the single
 * writer of balances, availability is server-derived, warehouse invariants hold,
 * and every lifecycle verb transitions the way the contract promises.
 */
final class InventoryContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_warehouse_create_keeps_a_single_default_and_lists(): void
    {
        $admin = $this->makeAdmin();

        $first = $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => 'MAIN',
            'name' => 'Main Warehouse',
            'isDefault' => true,
        ])->assertCreated()->assertJsonPath('code', 'MAIN')->assertJsonPath('isDefault', true);

        $second = $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => 'ANNEX',
            'name' => 'Annex',
        ])->assertCreated();

        // Exactly one default survives (§12): the second write must not create a
        // second default, and the first flag is either honoured or moved.
        $defaults = collect($this->actingAs($admin)->getJson('/api/v1/admin/warehouses')
            ->assertOk()->json('items'))
            ->filter(fn (array $w) => $w['isDefault'])->all();

        $this->assertCount(1, $defaults);
        $this->assertNotSame($first->json('id'), null);
        $this->assertNotSame($second->json('id'), null);
    }

    public function test_adjustment_writes_movement_and_authoritative_balance(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH1');
        $productId = $this->publishProduct($admin, 'LX-INV-1');

        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => 12,
        ])->assertCreated()->assertJsonPath('replayed', false)
            ->assertJsonPath('movement.onHandAfter', 12);

        // The picture is derived server-side, never recomputed by the client (§28).
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('sku', 'LX-INV-1')
            ->assertJsonPath('totals.onHand', 12)
            ->assertJsonPath('totals.available', 12);
    }

    public function test_adjustment_replays_on_same_idempotency_key(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH2');
        $productId = $this->publishProduct($admin, 'LX-INV-2');

        $body = [
            'warehouseId' => $warehouseId,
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

    public function test_reservation_holds_availability_and_settles(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH3');
        $productId = $this->publishProduct($admin, 'LX-INV-3');
        $this->adjust($admin, $warehouseId, $productId, 10);

        $reserved = $this->actingAs($admin)->postJson('/api/v1/admin/inventory/reservations', [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 4,
            'referenceType' => 'manual_hold',
        ])->assertCreated();
        $reservationId = $reserved->json('reservation.id');
        $reserved->assertJsonPath('reservation.status', 'active');

        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 10)
            ->assertJsonPath('totals.reserved', 4)
            ->assertJsonPath('totals.available', 6);

        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/reservations/{$reservationId}/settle", ['to' => 'released'])
            ->assertOk()->assertJsonPath('reservation.status', 'released');

        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.reserved', 0)
            ->assertJsonPath('totals.available', 10);
    }

    public function test_transfer_moves_stock_between_warehouses(): void
    {
        $admin = $this->makeAdmin();
        $from = $this->createWarehouse($admin, 'SRC');
        $to = $this->createWarehouse($admin, 'DST');
        $productId = $this->publishProduct($admin, 'LX-INV-4');
        $this->adjust($admin, $from, $productId, 9);

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/inventory/transfers', [
            'fromWarehouseId' => $from,
            'toWarehouseId' => $to,
            'lines' => [['sellableType' => 'product', 'sellableId' => $productId, 'requestedQty' => 9]],
        ])->assertCreated()->assertJsonPath('status', 'draft');

        $transferId = $created->json('id');
        $itemId = $created->json('items.0.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/transfers/{$transferId}/approve")->assertOk()
            ->assertJsonPath('status', 'approved');
        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/transfers/{$transferId}/dispatch")->assertOk()
            ->assertJsonPath('status', 'dispatched');

        // Source is drained on dispatch; destination learns nothing until receipt (§12).
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('inTransit', 9);

        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/transfers/{$transferId}/receive", [
            'lines' => [$itemId => 9],
        ])->assertOk()->assertJsonPath('status', 'received');

        $picture = $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk();
        $picture->assertJsonPath('totals.onHand', 9)->assertJsonPath('inTransit', 0);
        $balances = collect($picture->json('balances'))->keyBy(fn (array $b) => (string) $b['warehouseId']);
        $this->assertEquals(0, (float) $balances->get((string) $from)['onHand']);
        $this->assertEquals(9, (float) $balances->get((string) $to)['onHand']);
    }

    public function test_count_records_and_approve_true_up_balance(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH5');
        $productId = $this->publishProduct($admin, 'LX-INV-5');
        $this->adjust($admin, $warehouseId, $productId, 7);

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/inventory/counts', [
            'warehouseId' => $warehouseId,
            'scope' => 'full',
            'name' => 'Monthly count',
        ])->assertCreated()->assertJsonPath('status', 'draft');
        $countId = $created->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/counts/{$countId}/lines", [
            'lines' => [['sellableType' => 'product', 'sellableId' => $productId, 'countedQty' => 6]],
        ])->assertOk();

        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/counts/{$countId}/submit")->assertOk()
            ->assertJsonPath('status', 'pending_approval');
        $this->actingAs($admin)->postJson("/api/v1/admin/inventory/counts/{$countId}/approve")->assertOk()
            ->assertJsonPath('status', 'completed');

        // Approval posts the difference through the engine — on-hand equals counted.
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 6);
    }

    public function test_warehouse_delete_deactivates_when_history_exists(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH6');
        $productId = $this->publishProduct($admin, 'LX-INV-6');
        $this->adjust($admin, $warehouseId, $productId, 3);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/warehouses/{$warehouseId}")
            ->assertOk()->assertJsonPath('deactivated', true);

        $this->getJson('/api/v1/admin/warehouses')->assertOk()
            ->assertJsonPath('items.0.isActive', false);
    }

    public function test_inventory_requires_permission(): void
    {
        $this->getJson('/api/v1/admin/inventory')->assertUnauthorized();

        $customer = $this->makeUser('cust-inv@example.com', 'customer');
        $this->actingAs($customer)->getJson('/api/v1/admin/inventory')->assertForbidden();
    }

    /* ------------------------------------------------------------------ */

    private function createWarehouse(User $admin, string $code): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => $code,
            'name' => "Warehouse {$code}",
        ])->assertCreated()->json('id');
    }

    private function adjust(User $admin, int $warehouseId, int $productId, int $qty): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $qty,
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
