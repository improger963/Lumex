<?php

namespace Tests\Feature;

use App\Actions\Order\ExpireDueCartsAndCheckouts;
use App\Enums\AccountStatus;
use App\Enums\CheckoutStatus;
use App\Models\ChatConversation;
use App\Models\CheckoutSession;
use App\Models\Order;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V6 cart, checkout and orders
 * (spec §04–§26). Reuses the shared harness (SQLite in-memory, array cache, null
 * broadcast, sync queue) and drives the real HTTP stack so the enforced promises
 * are asserted exactly as a shopper observes them: one cart identity, server-side
 * quotation only, atomic + idempotent placement, inventory fenced through
 * InventoryEngine, and cancellation that restocks exactly once.
 */
final class OrderContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_authenticated_golden_path_places_idempotent_order_and_cancel_restocks(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-ORD');
        $productId = $this->publishProduct($admin, 'LX-ORD-1');
        $this->adjust($admin, $warehouseId, $productId, 10);

        // §04-§09 — the authenticated cart is re-priced on every read.
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 2,
        ])->assertCreated()->assertJsonPath('itemCount', 1);

        $cart = $this->actingAs($customer)->getJson('/api/v1/cart')->assertOk();
        $cart->assertJsonPath('items.0.sellableId', (string) $productId);
        $this->assertGreaterThan(0, (float) $cart->json('total'));

        // §11 — the session is bound to the caller, never to a posted cart id.
        $uuid = $this->actingAs($customer)
            ->postJson('/api/v1/checkout')
            ->assertCreated()
            ->assertJsonPath('status', 'open')
            ->json('id');
        $this->assertNotNull($uuid);

        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();

        // §12/§13 — pickup is free and cash is settle-later; promises stay honest.
        $quote = $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()
            ->assertJsonPath('delivery.available', true)
            ->assertJsonPath('delivery.fee', 0)
            ->assertJsonPath('payment.available', true)
            ->assertJsonPath('payment.settlement', 'reconciliation');
        $total = (float) $quote->json('totals.total');

        // §15-§17 — one atomic, idempotent placement.
        $placed = $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ord-place-0001',
            'confirmed' => true,
        ])->assertCreated()
            ->assertJsonPath('replayed', false)
            ->assertJsonPath('order.status', 'pending')
            ->assertJsonPath('order.paymentStatus', 'unpaid')
            ->assertJsonPath('order.fulfillmentStatus', 'unfulfilled');
        $orderId = (int) $placed->json('order.id');
        $this->assertStringStartsWith('ORD-', (string) $placed->json('order.orderNumber'));
        $this->assertEquals($total, (float) $placed->json('order.total'));

        // §16 — the same key replays the original order; no second row, no 201.
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ord-place-0001',
            'confirmed' => true,
        ])->assertOk()->assertJsonPath('replayed', true)
            ->assertJsonPath('order.id', (string) $orderId);

        // §23-§24 — placement fences stock through InventoryEngine (reserved, not sold).
        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")
            ->assertOk()
            ->assertJsonPath('totals.onHand', 10)
            ->assertJsonPath('totals.available', 8);

        // §29 — the customer sees exactly their own order.
        $this->actingAs($customer)->getJson('/api/v1/account/orders')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('items.0.id', (string) $orderId);
        $this->assertNull($placed->json('trackingToken'));
        // The displayed order number addresses the same owned order.
        $this->actingAs($customer)->getJson('/api/v1/account/orders/'.$placed->json('order.orderNumber'))
            ->assertOk()
            ->assertJsonPath('order.id', (string) $orderId);
        $this->actingAs($this->makeUser('other-'.uniqid().'@example.com', 'customer'))
            ->getJson("/api/v1/account/orders/{$orderId}")
            ->assertForbidden();

        // §26 — cancellation restocks once and lands the terminal status.
        $this->actingAs($customer)->postJson("/api/v1/account/orders/{$orderId}/cancel", [
            'reasonCode' => 'changed_mind',
        ])->assertOk()->assertJsonPath('restocked', true)
            ->assertJsonPath('order.status', 'cancelled');

        $this->actingAs($admin)->getJson("/api/v1/admin/inventory/product:{$productId}")
            ->assertOk()
            ->assertJsonPath('totals.onHand', 10)
            ->assertJsonPath('totals.available', 10);
    }

    public function test_placement_requires_an_idempotency_key(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-KEY');
        $productId = $this->publishProduct($admin, 'LX-ORD-2');
        $this->adjust($admin, $warehouseId, $productId, 5);

        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 1,
        ])->assertCreated();

        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        // §16 — no key, no placement.
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", ['confirmed' => true])
            ->assertStatus(422)
            ->assertJsonPath('code', 'IDEMPOTENCY_REQUIRED');
    }

    public function test_cart_line_can_be_added_by_sku_and_unknown_sku_is_refused(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('sku-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-SKU');
        $productId = $this->publishProduct($admin, 'LX-ORD-SKU');
        $this->adjust($admin, $warehouseId, $productId, 5);

        // The storefront addresses lines by SKU; the server resolves the sellable.
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sku' => 'LX-ORD-SKU',
            'quantity' => 2,
        ])->assertCreated()
            ->assertJsonPath('items.0.sellableId', (string) $productId)
            ->assertJsonPath('items.0.quantity', 2);

        // No silent substitution: an unknown SKU is a loud 404.
        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sku' => 'LX-DOES-NOT-EXIST',
            'quantity' => 1,
        ])->assertNotFound();

        // Neither identity → validation error.
        $this->actingAs($customer)->postJson('/api/v1/cart/items', ['quantity' => 1])
            ->assertStatus(422);
    }

    public function test_guest_places_order_and_can_track_it_with_its_token(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-GST');
        $productId = $this->publishProduct($admin, 'LX-ORD-3');
        $this->adjust($admin, $warehouseId, $productId, 6);

        // Drop the fixture principals so the flow below is a true guest (§05).
        $this->app['auth']->forgetGuards();

        // §05/§30 — an unknown guest gets an opaque token back and keeps it.
        $added = $this->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 2,
        ])->assertCreated();
        $token = $added->headers->get('X-Cart-Token');
        $this->assertNotNull($token);
        $this->assertSame(2.0, (float) $added->json('quantity'));

        // §08 — the engine (not the request) enforces per-unit integrality.
        $this->withHeaders(['X-Cart-Token' => (string) $token])
            ->postJson('/api/v1/cart/items', [
                'sellableType' => 'product',
                'sellableId' => $productId,
                'quantity' => 1.5,
            ])
            ->assertStatus(422);

        $guest = ['X-Cart-Token' => (string) $token];

        $uuid = $this->withHeaders($guest)
            ->postJson('/api/v1/checkout')
            ->assertCreated()
            ->json('id');

        $this->withHeaders($guest)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
            'contactName' => 'Guest Shopper',
            'contactPhone' => '+374 10 000000',
        ])->assertOk();

        $this->withHeaders($guest)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        $placed = $this->withHeaders($guest)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ord-guest-0001',
            'confirmed' => true,
        ])->assertCreated()->assertJsonPath('order.status', 'pending');
        $orderNumber = (string) $placed->json('order.orderNumber');

        // §30 — tracking is token-scoped: right token shows the order, wrong one 404s.
        $secret = (string) Order::query()->where('order_number', $orderNumber)->value('guest_access_token');
        $this->assertNotSame('', $secret);
        // The placing guest receives that credential exactly once, in the placement body.
        $this->assertSame($secret, (string) $placed->json('trackingToken'));

        $this->getJson("/api/v1/orders/track/{$orderNumber}?token={$secret}")
            ->assertOk()
            ->assertJsonPath('order.orderNumber', $orderNumber);
        $this->getJson("/api/v1/orders/track/{$orderNumber}?token=nope")
            ->assertNotFound();
    }

    public function test_online_payment_method_is_rejected_at_placement(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-PAY');
        $productId = $this->publishProduct($admin, 'LX-ORD-4');
        $this->adjust($admin, $warehouseId, $productId, 3);

        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 1,
        ])->assertCreated();

        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'idram',
        ])->assertOk();

        // §13 — configured-but-unprocessed providers quote as unavailable...
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()
            ->assertJsonPath('payment.available', false)
            ->assertJsonPath('payment.reason', 'PAYMENT_ONLINE_UNAVAILABLE');

        // ...and placement refuses them outright; no fake capture happens.
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ord-pay-0001',
            'confirmed' => true,
        ])->assertStatus(422)->assertJsonPath('code', 'PAYMENT_METHOD_INVALID');
    }

    public function test_checkout_refuses_to_drive_another_shoppers_session(): void
    {
        $admin = $this->makeAdmin();
        $owner = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $intruder = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-OWN');
        $productId = $this->publishProduct($admin, 'LX-ORD-5');
        $this->adjust($admin, $warehouseId, $productId, 4);

        $this->actingAs($owner)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 1,
        ])->assertCreated();
        $uuid = $this->actingAs($owner)->postJson('/api/v1/checkout')->assertCreated()->json('id');

        // §36 — ownership is re-asserted on every session call.
        $this->actingAs($intruder)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
        ])->assertForbidden();
        $this->actingAs($intruder)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'ord-own-0001',
            'confirmed' => true,
        ])->assertForbidden();
    }

    public function test_lapsed_checkout_expires_and_the_sweep_materialises_it(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-TTL');
        $productId = $this->publishProduct($admin, 'LX-ORD-6');
        $this->adjust($admin, $warehouseId, $productId, 3);

        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 1,
        ])->assertCreated();
        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');

        $this->travel((int) config('lumex.orders.checkout_ttl', 1800) + 5)->seconds();

        // §11 — the sweep materialises what the engines already enforce lazily.
        $out = app(ExpireDueCartsAndCheckouts::class)->handle();
        $this->assertGreaterThanOrEqual(1, $out['checkouts']);
        $this->assertSame(
            CheckoutStatus::Expired,
            CheckoutSession::query()->where('uuid', $uuid)->sole()->status,
        );

        // A lapsed session is a hard 410, never a silent resurrection.
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertStatus(410)
            ->assertJsonPath('code', 'CHECKOUT_EXPIRED');

        // Idempotent: a second run reports nothing new.
        $this->assertSame(0, app(ExpireDueCartsAndCheckouts::class)->handle()['checkouts']);

        $this->travelBack();
    }

    public function test_a_guest_order_does_not_carry_a_visitor_id_claimed_by_another_browser(): void
    {
        $admin = $this->makeAdmin();
        $warehouseId = $this->createWarehouse($admin, 'WH-D10');
        $productId = $this->publishProduct($admin, 'LX-ORD-D10');
        $this->adjust($admin, $warehouseId, $productId, 5);

        // Drop the fixture principals so the flow below is a true guest (§05).
        $this->app['auth']->forgetGuards();

        // Another browser already established this visitor identity (audit D10):
        // the server knows the id, so it is not a free name to pick.
        ChatConversation::query()->create([
            'uuid' => 'a0000000-0000-4000-8000-00000000d010',
            'visitor_id' => 'vis-claimed-d10',
            'visitor_name' => 'Օրիգինալ Անուն',
            'visitor_contact' => 'owner@example.com',
            'visitor_contact_lower' => 'owner@example.com',
            'status' => 'open',
            'locale' => 'hy',
            'unread_by_admin' => 0,
            'unread_by_visitor' => 0,
            'last_message_at' => now(),
        ]);

        $orderId = $this->guestOrder('LX-ORD-D10', 'vis-claimed-d10', 'ord-d10-claimed');

        // The claimed id belongs to another browser: it is not written onto the
        // order, so it cannot become this guest's bell bucket either.
        $this->assertNull(Order::query()->where('id', $orderId)->value('visitor_id'));

        // A visitor id the server has never seen IS written on — that is the
        // moment the server establishes the identity for this browser.
        $freshId = $this->guestOrder('LX-ORD-D10', 'vis-fresh-d10', 'ord-d10-fresh');

        $this->assertSame('vis-fresh-d10', (string) Order::query()->where('id', $freshId)->value('visitor_id'));
    }

    /**
     * Place one guest order and return its id.
     */
    private function guestOrder(string $sku, string $visitorId, string $idempotencyKey): int
    {
        $added = $this->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $this->productId($sku),
            'quantity' => 1,
        ])->assertCreated();
        $token = (string) $added->headers->get('X-Cart-Token');
        $guest = ['X-Cart-Token' => $token];

        $uuid = $this->withHeaders($guest)->postJson('/api/v1/checkout')->assertCreated()->json('id');

        $this->withHeaders($guest)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'pickup',
            'paymentMethod' => 'cash_on_delivery',
            'contactName' => 'Guest Shopper',
            'contactPhone' => '+374 10 000000',
        ])->assertOk();

        $this->withHeaders($guest)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        $placed = $this->withHeaders($guest)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => $idempotencyKey,
            'confirmed' => true,
            'visitorId' => $visitorId,
        ])->assertCreated();

        return (int) $placed->json('order.id');
    }

    private function productId(string $sku): int
    {
        return (int) \App\Models\Product::query()->where('sku', $sku)->value('id');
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
