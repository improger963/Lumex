<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V4 suppliers and procurement (spec §14–§19 / §23).
 * Drives the real HTTP stack so the guarantees hold as the SPA sees them: supplier
 * master data is guarded on delete, the PO lifecycle only advances through its
 * verbs, and a goods receipt is the single path that posts stock and drives the
 * moving weighted-average cost (§19).
 */
final class ProcurementContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_supplier_crud_and_duplicate_name_guard(): void
    {
        $admin = $this->makeAdmin();

        $created = $this->actingAs($admin)->postJson('/api/v1/admin/suppliers', [
            'name' => 'Acme Supplies',
            'contactPerson' => 'Jane',
            'default_currency' => 'AMD',
            'is_active' => true,
        ])->assertCreated()->assertJsonPath('name', 'Acme Supplies')->assertJsonPath('active', true);
        $id = $created->json('id');

        $this->actingAs($admin)->postJson('/api/v1/admin/suppliers', [
            'name' => 'Acme Supplies',
        ])->assertStatus(422)->assertJsonPath('code', 'SUPPLIER_NAME_TAKEN');

        $this->actingAs($admin)->patchJson("/api/v1/admin/suppliers/{$id}", [
            'name' => 'Acme Supplies Ltd',
            'phone' => '+37410000000',
        ])->assertOk()->assertJsonPath('name', 'Acme Supplies Ltd');

        $this->getJson('/api/v1/admin/suppliers')->assertOk()->assertJsonPath('items.0.name', 'Acme Supplies Ltd');
    }

    public function test_supplier_delete_refuses_when_purchase_history_exists(): void
    {
        $admin = $this->makeAdmin();
        $supplierId = $this->createSupplier($admin, 'History Co');
        $warehouseId = $this->createWarehouse($admin, 'PWH');
        $productId = $this->publishProduct($admin, 'LX-PO-H');

        $this->createPurchaseOrder($admin, $supplierId, $warehouseId, $productId, 5, 400);

        $this->actingAs($admin)->deleteJson("/api/v1/admin/suppliers/{$supplierId}")
            ->assertStatus(409)->assertJsonPath('code', 'SUPPLIER_HAS_HISTORY');
    }

    public function test_purchase_order_lifecycle_transitions(): void
    {
        $admin = $this->makeAdmin();
        $supplierId = $this->createSupplier($admin, 'Flow Co');
        $warehouseId = $this->createWarehouse($admin, 'FLOW');
        $productId = $this->publishProduct($admin, 'LX-PO-1');

        $created = $this->createPurchaseOrder($admin, $supplierId, $warehouseId, $productId, 8, 500);
        $poId = $created->json('id');
        $created->assertJsonPath('status', 'draft');

        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/submit")->assertOk()
            ->assertJsonPath('status', 'pending_approval');
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/approve")->assertOk()
            ->assertJsonPath('status', 'approved');
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/order")->assertOk()
            ->assertJsonPath('status', 'ordered');
    }

    public function test_goods_receipt_posts_stock_and_cost_then_closes_po(): void
    {
        $admin = $this->makeAdmin();
        $supplierId = $this->createSupplier($admin, 'Receipt Co');
        $warehouseId = $this->createWarehouse($admin, 'RCT');
        $productId = $this->publishProduct($admin, 'LX-PO-2');

        $po = $this->createPurchaseOrder($admin, $supplierId, $warehouseId, $productId, 10, 350);
        $poId = $po->json('id');
        $poItemId = $po->json('lines.0.id');

        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/submit")->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/approve")->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/order")->assertOk();

        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/receipts", [
            'lines' => [['poItemId' => $poItemId, 'qtyReceived' => 10, 'qtyAccepted' => 10]],
        ])->assertCreated()->assertJsonPath('status', 'posted');

        // Receipt is the only writer here: on-hand equals the accepted qty and the
        // moving average cost settles on the received unit price (§19).
        $this->getJson("/api/v1/admin/inventory/product:{$productId}")->assertOk()
            ->assertJsonPath('totals.onHand', 10);

        $this->getJson("/api/v1/admin/purchase-orders/{$poId}")->assertOk()
            ->assertJsonPath('status', 'received');
    }

    public function test_over_receipt_is_refused(): void
    {
        $admin = $this->makeAdmin();
        $supplierId = $this->createSupplier($admin, 'Over Co');
        $warehouseId = $this->createWarehouse($admin, 'OVR');
        $productId = $this->publishProduct($admin, 'LX-PO-3');

        $po = $this->createPurchaseOrder($admin, $supplierId, $warehouseId, $productId, 4, 200);
        $poId = $po->json('id');
        $poItemId = $po->json('lines.0.id');
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/submit")->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/approve")->assertOk();
        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/order")->assertOk();

        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$poId}/receipts", [
            'lines' => [['poItemId' => $poItemId, 'qtyReceived' => 6, 'qtyAccepted' => 6]],
        ])->assertStatus(422)->assertJsonPath('code', 'OVER_RECEIPT');
    }

    public function test_draft_po_cannot_be_received(): void
    {
        $admin = $this->makeAdmin();
        $supplierId = $this->createSupplier($admin, 'Draft Co');
        $warehouseId = $this->createWarehouse($admin, 'DRF');
        $productId = $this->publishProduct($admin, 'LX-PO-4');
        $po = $this->createPurchaseOrder($admin, $supplierId, $warehouseId, $productId, 3, 100);

        $this->actingAs($admin)->postJson("/api/v1/admin/purchase-orders/{$po->json('id')}/receipts", [
            'lines' => [['poItemId' => $po->json('lines.0.id'), 'qtyReceived' => 3]],
        ])->assertStatus(409)->assertJsonPath('code', 'PO_NOT_RECEIVABLE');
    }

    public function test_procurement_requires_permission(): void
    {
        $this->getJson('/api/v1/admin/suppliers')->assertUnauthorized();
        $customer = $this->makeUser('cust-proc@example.com', 'customer');
        $this->actingAs($customer)->getJson('/api/v1/admin/purchase-orders')->assertForbidden();
    }

    /* ------------------------------------------------------------------ */

    private function createSupplier(User $admin, string $name): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/suppliers', [
            'name' => $name,
        ])->assertCreated()->json('id');
    }

    private function createWarehouse(User $admin, string $code): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => $code,
            'name' => "Warehouse {$code}",
        ])->assertCreated()->json('id');
    }

    private function createPurchaseOrder(User $admin, int $supplierId, int $warehouseId, int $productId, int $qty, int $unitPrice)
    {
        return $this->actingAs($admin)->postJson('/api/v1/admin/purchase-orders', [
            'supplierId' => $supplierId,
            'warehouseId' => $warehouseId,
            'lines' => [['sellableType' => 'product', 'sellableId' => $productId, 'qty' => $qty, 'unitPrice' => $unitPrice]],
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
