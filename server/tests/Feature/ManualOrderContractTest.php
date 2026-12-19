<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Order;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for the staff manual-order workspace (Backend V6 §35). The
 * point is that a manual order is NOT a second money path: it drives the SAME
 * cart → checkout → PlaceOrder pipeline as the storefront, scoped to a dedicated
 * guest cart, so pricing, stock fencing and the order ledger are identical. The
 * operator's identity is recorded as `created_by_staff_id`, never as the
 * customer, and the commit fails closed (QUOTE_STALE) when the reviewed numbers
 * moved.
 */
final class ManualOrderContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_staff_manual_order_quotes_and_places_through_the_shared_pipeline(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-MAN');
        $productId = $this->publishProduct($admin, 'LX-MAN-1');
        $this->adjust($admin, $warehouseId, $productId, 10);

        $payload = [
            'items' => [['productId' => $productId, 'qty' => 2]],
            'customer' => ['name' => 'Aram Sargsyan', 'phone' => '+37491223344'],
            'source' => 'telephone',
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'Marshal 12', 'method' => 'yerevan_courier'],
            'payment' => 'cash_on_delivery',
        ];

        // §35 — the quote is the engines' honest projection, money in major units.
        $quote = $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual/quote', $payload)
            ->assertOk()
            ->assertJsonStructure(['session', 'fingerprint', 'subtotal', 'discount', 'shippingCost', 'total', 'vatRate', 'vatAmount', 'couponRejected']);
        $this->assertGreaterThan(0, (float) $quote->json('total'));
        $session = (string) $quote->json('session');
        $fingerprint = (string) $quote->json('fingerprint');

        // §35 — the commit places through PlaceOrder; the operator is the staff
        // actor, the contact block is the customer, stock is fenced.
        $placed = $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual', [
            ...$payload,
            'session' => $session,
            'expectedQuoteFingerprint' => $fingerprint,
            'operationId' => 'man-place-0001',
        ])->assertCreated()
            ->assertJsonPath('replayed', false)
            ->assertJsonPath('value.status', 'pending')
            ->assertJsonPath('value.source', 'telephone');
        $this->assertEquals((float) $quote->json('total'), (float) $placed->json('value.total'));
        $this->assertStringStartsWith('ORD-', (string) $placed->json('value.orderNumber'));

        $order = Order::query()->findOrFail((int) $placed->json('value.id'));
        $this->assertSame($admin->id, $order->created_by_staff_id, 'the operator is recorded as the staff actor');
        $this->assertNull($order->user_id, 'a manual order never inherits the operator as customer');
        $this->assertSame(1, $order->items()->count());

        // §16 — the same operationId replays the original order; no second row.
        $replay = $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual', [
            ...$payload,
            'session' => $session,
            'expectedQuoteFingerprint' => $fingerprint,
            'operationId' => 'man-place-0001',
        ])->assertOk()->assertJsonPath('replayed', true);
        $this->assertSame($placed->json('value.id'), $replay->json('value.id'));
    }

    public function test_manual_order_commit_fails_closed_when_the_quote_stale(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-MAN2');
        $productId = $this->publishProduct($admin, 'LX-MAN-2');
        $this->adjust($admin, $warehouseId, $productId, 10);

        $quote = $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual/quote', [
            'items' => [['productId' => $productId, 'qty' => 1]],
            'customer' => ['name' => 'Narine', 'phone' => '+37491000000'],
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'A', 'method' => 'pickup'],
            'payment' => 'cash_on_delivery',
        ])->assertOk();

        // A fingerprint the staff member never reviewed must be refused, never
        // charged silently (§14/§35).
        $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual', [
            'items' => [['productId' => $productId, 'qty' => 1]],
            'customer' => ['name' => 'Narine', 'phone' => '+37491000000'],
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'A', 'method' => 'pickup'],
            'payment' => 'cash_on_delivery',
            'session' => $quote->json('session'),
            'expectedQuoteFingerprint' => 'stale-fingerprint-000000',
            'operationId' => 'man-stale-0001',
        ])->assertStatus(409)->assertJsonPath('code', 'QUOTE_STALE');
    }

    public function test_coupon_without_a_customer_is_rejected_up_front(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-MAN3');
        $productId = $this->publishProduct($admin, 'LX-MAN-3');
        $this->adjust($admin, $warehouseId, $productId, 10);

        // §25 — a coupon is redeemed against a customer identity; typing a code
        // without one can never consume it, so the request refuses it up front.
        $this->actingAs($admin)->postJson('/api/v1/admin/orders/manual/quote', [
            'items' => [['productId' => $productId, 'qty' => 1]],
            'customer' => ['name' => 'A', 'phone' => '+37491111111'],
            'shipping' => ['region' => 'yerevan', 'city' => 'Yerevan', 'address' => 'A', 'method' => 'pickup'],
            'payment' => 'cash_on_delivery',
            'couponCode' => 'SOME-CODE',
        ])->assertStatus(422);
    }

    private function createWarehouse(User $admin, string $code): int
    {
        return (int) $this->actingAs($admin)->postJson('/api/v1/admin/warehouses', [
            'code' => $code,
            'name' => $code.' Warehouse',
            'isDefault' => true,
        ])->assertCreated()->json('id');
    }

    private function adjust(User $admin, int $warehouseId, int $productId, float $quantity): void
    {
        $this->actingAs($admin)->postJson('/api/v1/admin/inventory/adjustments', [
            'warehouseId' => $warehouseId,
            'sellableType' => 'product',
            'sellableId' => $productId,
            'reason' => 'opening',
            'quantity' => $quantity,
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
            'price' => 10000,
            'categoryId' => $categoryId,
        ])->assertCreated()->json('id');

        $this->actingAs($admin)->postJson("/api/v1/admin/catalog/products/{$id}/status", ['to' => 'published'])->assertOk();

        return $id;
    }

    private function makeAdmin(): User
    {
        $user = User::query()->create([
            'name' => 'Admin User',
            'email' => 'admin-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $user->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $user->refresh();
    }
}
