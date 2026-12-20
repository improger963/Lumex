<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\StoreSetting;
use App\Models\User;
use App\Services\Delivery\DeliveryTariffResolver;
use App\Services\Settings\StoreSettingsService;
use Database\Seeders\PricingConfigSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * BUG-013 — one authoritative delivery tariff model. The settings document is
 * the single management surface: checkout, quotes and order placement charge
 * from it (zone override → method default → global threshold), the env
 * catalogue is only a fallback, and the conflict report surfaces disagreements
 * across sources without ever overwriting a commercial rate.
 */
final class DeliveryUnificationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(PricingConfigSeeder::class);
    }

    public function test_the_default_document_already_agrees_with_the_env_catalogue(): void
    {
        $admin = $this->makeAdmin();

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/delivery/config-conflicts')
            ->assertOk()
            ->assertJsonPath('conflicts', []);
    }

    public function test_checkout_charges_the_zone_tariff_from_the_settings_document(): void
    {
        $customer = $this->seedCartedCustomer();

        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier',
            'deliveryRegion' => 'syunik',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();

        // Syunik's zone rate in the document is 3000 AMD — the env catalogue
        // would have charged the flat 2500 regions tariff.
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()
            ->assertJsonPath('delivery.available', true)
            ->assertJsonPath('delivery.region', 'syunik')
            ->assertJsonPath('delivery.fee', 3000)
            ->assertJsonPath('delivery.feeSource', 'settings_region')
            ->assertJsonPath('totals.deliveryFee', 3000);
    }

    public function test_checkout_falls_back_to_the_method_tariff_without_a_zone(): void
    {
        $customer = $this->seedCartedCustomer();

        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();

        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()
            ->assertJsonPath('delivery.region', null)
            ->assertJsonPath('delivery.fee', 2500)
            ->assertJsonPath('delivery.feeSource', 'settings_method');
    }

    public function test_a_method_disabled_in_settings_is_refused_at_checkout(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->seedCartedCustomer();

        $methods = app(StoreSettingsService::class)->document()['shippingMethods'];
        foreach ($methods as &$row) {
            if (($row['id'] ?? null) === 'regions_courier') {
                $row['enabled'] = false;
            }
        }
        app(StoreSettingsService::class)->updateStore(['shippingMethods' => $methods], $admin);

        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertStatus(422)->assertJsonPath('code', 'DELIVERY_METHOD_INVALID');
    }

    public function test_free_shipping_threshold_from_settings_zeroes_the_fee(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->seedCartedCustomer();

        // Owner lowers the regions method threshold to 15 000 AMD; the 20 000
        // AMD cart now qualifies — the fee must vanish at quote time.
        $methods = app(StoreSettingsService::class)->document()['shippingMethods'];
        foreach ($methods as &$row) {
            if (($row['id'] ?? null) === 'regions_courier') {
                $row['freeAbove'] = 15000;
            }
        }
        app(StoreSettingsService::class)->updateStore(['shippingMethods' => $methods], $admin);

        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();

        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()
            ->assertJsonPath('delivery.fee', 0)
            ->assertJsonPath('delivery.freeByThreshold', true);
    }

    public function test_historical_order_delivery_fee_is_never_rewritten_by_later_settings(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->seedCartedCustomer();

        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier',
            'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")->assertOk();

        $placed = $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'b13-fee-'.uniqid(),
            'confirmed' => true,
            'shippingAddress' => [
                'recipientName' => 'Test Buyer',
                'phone' => '+37400000000',
                'country' => 'AM',
                'region' => 'kotayk',
                'city' => 'Hrazdan',
            ],
        ])->assertCreated();
        $orderId = (int) $placed->json('order.id');
        // Kotayk zone rate at placement time: 2000 AMD.
        $this->assertEquals(2000, (float) $placed->json('order.deliveryFee'));

        // The owner raises the regions tariff afterwards — the placed order must
        // keep the fee it was actually charged.
        $methods = app(StoreSettingsService::class)->document()['shippingMethods'];
        foreach ($methods as &$row) {
            if (($row['id'] ?? null) === 'regions_courier') {
                $row['cost'] = 9999;
            }
        }
        app(StoreSettingsService::class)->updateStore(['shippingMethods' => $methods], $admin);

        $this->actingAs($customer)->getJson("/api/v1/account/orders/{$orderId}")
            ->assertOk()
            ->assertJsonPath('order.deliveryFee', 2000);
    }

    public function test_the_conflict_report_lists_disagreement_without_overwriting(): void
    {
        $admin = $this->makeAdmin();

        $methods = app(StoreSettingsService::class)->document()['shippingMethods'];
        foreach ($methods as &$row) {
            if (($row['id'] ?? null) === 'regions_courier') {
                $row['cost'] = 9999;
            }
        }
        app(StoreSettingsService::class)->updateStore(['shippingMethods' => $methods], $admin);

        $conflicts = $this->actingAs($admin)
            ->getJson('/api/v1/admin/delivery/config-conflicts')
            ->assertOk()
            ->json('conflicts');

        $feeConflict = null;
        foreach ($conflicts as $conflict) {
            if (($conflict['method'] ?? null) === 'regions_courier' && ($conflict['field'] ?? null) === 'fee_minor') {
                $feeConflict = $conflict;
            }
        }
        $this->assertNotNull($feeConflict, 'the diverging regions tariff must be reported');
        $this->assertSame('settings_vs_config', $feeConflict['scope']);
        $this->assertSame(999900, $feeConflict['settings']);
        $this->assertSame(250000, $feeConflict['config']);
        $this->assertSame('settings', $feeConflict['authoritative']);

        // Neither source was touched by the report itself.
        $this->assertSame(250000, (int) config('lumex.orders.delivery_methods.regions_courier.cost_minor'));
        $doc = app(StoreSettingsService::class)->document();
        foreach ($doc['shippingMethods'] as $row) {
            if (($row['id'] ?? null) === 'regions_courier') {
                $this->assertSame(9999, $row['cost']);
            }
        }
    }

    public function test_customer_is_refused_on_the_conflict_report(): void
    {
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');

        $this->actingAs($customer)
            ->getJson('/api/v1/admin/delivery/config-conflicts')
            ->assertForbidden();
    }

    public function test_the_resolver_keeps_pickup_independent_and_never_charges_it(): void
    {
        $resolver = app(DeliveryTariffResolver::class);

        $pickup = $resolver->forMethod('pickup');
        $this->assertTrue($pickup['enabled']);
        $this->assertFalse($pickup['courier']);
        $this->assertSame(0, $pickup['fee_minor']);

        $unknown = $resolver->forMethod('does_not_exist');
        $this->assertFalse($unknown['enabled']);
        $this->assertSame(0, $unknown['fee_minor']);

        $none = $resolver->forMethod(null);
        $this->assertFalse($none['enabled']);
        $this->assertFalse($none['courier']);
    }

    public function test_zone_projection_preserves_all_effective_legacy_tariffs_without_writing(): void
    {
        $service = app(StoreSettingsService::class);
        $service->document();
        $row = StoreSetting::query()->where('group_key', StoreSetting::GROUP_STORE)->firstOrFail();
        $raw = $row->data;
        $raw['regions'] = [
            ['id' => 'new-zone', 'name' => ['hy' => 'Գոտի', 'ru' => 'Зона'], 'shippingCost' => 2345],
            ['id' => 'zero', 'name' => ['hy' => 'Զրո', 'ru' => 'Ноль'], 'shippingCost' => 1234, 'freeAbove' => 0],
        ];
        $raw['shippingMethods'][0]['freeAbove'] = 42000;
        $raw['shippingMethods'][1]['freeAbove'] = 87000;
        $raw['shippingMethods'][1]['regionTransitDays'] = ['new-zone' => ['min' => 2, 'max' => 4]];
        $row->forceFill(['data' => $raw])->save();
        $before = [];
        foreach ($raw['regions'] as $zone) {
            foreach (['yerevan_courier', 'regions_courier', 'pickup'] as $method) {
                $before[$zone['id']][$method] = DeliveryTariffResolver::forDocument($raw, $method, $zone['id']);
            }
        }
        $doc = $service->document();
        $this->assertSame($raw, $row->fresh()->data, 'GET must not mutate settings or their version');
        $this->assertEquals(87000, $doc['regions'][0]['freeAbove']);
        $this->assertSame(['min' => 2, 'max' => 4], $doc['regions'][0]['transitDays']);
        $this->assertSame(['hy' => '2–4 աշխ. օր', 'ru' => '2–4 раб. дн.'], $doc['regions'][0]['description']);
        foreach ($before as $zone => $tariffs) {
            foreach ($tariffs as $method => $tariff) {
                $after = DeliveryTariffResolver::forDocument($doc, $method, $zone);
                $this->assertSame($tariff['fee_minor'], $after['fee_minor']);
                if ($tariff['courier']) {
                    $this->assertSame($tariff['free_above_minor'], $after['free_above_minor']);
                }
            }
        }
        $saved = $service->updateStore(['regions' => $doc['regions'], 'pickupEnabled' => true], $this->makeAdmin(), $doc['version']);
        $this->assertEquals(0, $saved['regions'][1]['freeAbove']);
        $this->assertSame(4200000, app(DeliveryTariffResolver::class)->forMethod('yerevan_courier', 'new-zone')['free_above_minor']);
        $this->assertSame(8700000, app(DeliveryTariffResolver::class)->forMethod('regions_courier', 'new-zone')['free_above_minor']);
        $saved['regions'][0]['freeAbove'] = 55000;
        $service->updateStore(['regions' => $saved['regions'], 'pickupEnabled' => true], $this->makeAdmin(), $saved['version']);
        $this->assertSame(5500000, app(DeliveryTariffResolver::class)->forMethod('yerevan_courier', 'new-zone')['free_above_minor']);
    }

    public function test_unified_zone_save_preserves_locking_and_rejects_invalid_timeframes(): void
    {
        $admin = $this->makeAdmin();
        $doc = app(StoreSettingsService::class)->document();
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'regions' => $doc['regions'], 'pickupEnabled' => true, 'expectedVersion' => $doc['version'] + 1,
        ])->assertStatus(409)->assertJsonPath('code', 'VERSION_CONFLICT');
        $doc['regions'][0]['transitDays'] = ['min' => 5, 'max' => 2];
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'regions' => $doc['regions'], 'pickupEnabled' => true, 'expectedVersion' => $doc['version'],
        ])->assertStatus(422);
    }

    public function test_unified_delivery_rejects_malformed_zones_and_duplicate_tariff_inputs_without_writing(): void
    {
        $admin = $this->makeAdmin();
        $service = app(StoreSettingsService::class);
        $doc = $service->document();
        $row = StoreSetting::query()->where('group_key', StoreSetting::GROUP_STORE)->firstOrFail();
        $stored = $row->data;

        foreach ([null, 'invalid', ['invalid']] as $zones) {
            $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
                'regions' => $zones, 'pickupEnabled' => false, 'expectedVersion' => $doc['version'],
            ])->assertStatus(422);
        }
        foreach (['shippingMethods' => $doc['shippingMethods'], 'freeShippingThreshold' => 0] as $key => $value) {
            $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
                'regions' => $doc['regions'], 'pickupEnabled' => false, $key => $value,
            ])->assertStatus(422);
        }
        $zones = $doc['regions'];
        unset($zones[0]['freeAbove']);
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'regions' => $zones, 'pickupEnabled' => false,
        ])->assertStatus(422);

        $this->assertSame($stored, $row->fresh()->data);
        $this->assertSame($doc['version'], $service->document()['version']);
    }

    public function test_disabled_or_deleted_zones_cannot_be_quoted_or_placed_but_pickup_survives(): void
    {
        $admin = $this->makeAdmin();
        $customer = $this->seedCartedCustomer();
        $uuid = $this->beginCheckout($customer);
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier', 'deliveryRegion' => 'syunik', 'paymentMethod' => 'cash_on_delivery',
        ])->assertOk();
        $doc = app(StoreSettingsService::class)->document();
        foreach ($doc['regions'] as &$zone) {
            $zone['enabled'] = false;
        }
        unset($zone);
        app(StoreSettingsService::class)->updateStore(['regions' => $doc['regions'], 'pickupEnabled' => true], $admin);
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/quote")
            ->assertOk()->assertJsonPath('delivery.available', false);
        $this->actingAs($customer)->postJson("/api/v1/checkout/{$uuid}/place", [
            'idempotencyKey' => 'disabled-zone-'.uniqid(), 'confirmed' => true,
        ])->assertStatus(422)->assertJsonPath('code', 'DELIVERY_METHOD_INVALID');
        app(StoreSettingsService::class)->updateStore(['regions' => [], 'pickupEnabled' => true], $admin);
        $this->assertSame([], app(StoreSettingsService::class)->publicView()['regions']);
        $this->assertFalse(app(DeliveryTariffResolver::class)->isEnabled('regions_courier', 'syunik'));
        $this->assertTrue(app(DeliveryTariffResolver::class)->isEnabled('pickup', 'syunik'));
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", [
            'deliveryMethod' => 'regions_courier', 'deliveryRegion' => 'syunik',
        ])->assertStatus(422)->assertJsonPath('code', 'DELIVERY_METHOD_INVALID');
        $this->actingAs($customer)->patchJson("/api/v1/checkout/{$uuid}", ['deliveryMethod' => 'pickup'])->assertOk();
    }

    public function test_new_zone_crud_and_zero_threshold_round_trip_through_public_settings(): void
    {
        $admin = $this->makeAdmin();
        $service = app(StoreSettingsService::class);
        $doc = $service->document();
        $zone = ['id' => 'custom', 'name' => ['hy' => 'Նոր գոտի', 'ru' => 'Новая зона'],
            'shippingCost' => 1777, 'freeAbove' => 0, 'enabled' => true, 'transitDays' => ['min' => 2, 'max' => 3]];
        $this->actingAs($admin)->putJson('/api/v1/admin/settings/store', [
            'regions' => [$zone], 'pickupEnabled' => false, 'expectedVersion' => $doc['version'],
        ])->assertOk();
        $public = $service->publicView();
        $this->assertCount(1, $public['regions']);
        $this->assertEquals(1777, $public['regions'][0]['shippingCost']);
        $this->assertEquals(0, $public['regions'][0]['freeAbove']);
        $this->assertFalse(app(DeliveryTariffResolver::class)->isEnabled('pickup'));
        $tariff = app(DeliveryTariffResolver::class)->forMethod('regions_courier', 'custom');
        $this->assertSame(177700, $tariff['fee_minor']);
        $this->assertSame(0, $tariff['free_above_minor']);
        $service->updateStore(['regions' => [], 'pickupEnabled' => true], $admin, $public['version']);
        $this->assertSame([], $service->document()['regions']);
    }

    // ── harness ──────────────────────────────────────────────────────────────

    /** A customer holding 2 × 10 000 AMD in the cart (20 000 AMD goods net). */
    private function seedCartedCustomer(): User
    {
        $admin = $this->makeAdmin();
        $customer = $this->makeUser('buyer-'.uniqid().'@example.com', 'customer');
        $warehouseId = $this->createWarehouse($admin, 'WH-B13-'.uniqid());
        $productId = $this->publishProduct($admin, 'LX-B13-'.uniqid());
        $this->adjust($admin, $warehouseId, $productId, 10);

        $this->actingAs($customer)->postJson('/api/v1/cart/items', [
            'sellableType' => 'product',
            'sellableId' => $productId,
            'quantity' => 2,
        ])->assertCreated();

        return $customer;
    }

    private function beginCheckout(User $customer): string
    {
        $uuid = $this->actingAs($customer)->postJson('/api/v1/checkout')->assertCreated()->json('id');
        $this->assertNotNull($uuid);

        return (string) $uuid;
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
