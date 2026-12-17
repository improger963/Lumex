<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Smoke coverage for the Backend V7 commerce API surface (payments, refunds,
 * returns, delivery, webhooks). Exercises the real HTTP stack — routes →
 * middleware → policies → controllers — so the RBAC gates, the public webhook
 * ingress and the customer/admin split are asserted exactly as the SPA and
 * admin UI will observe them. Deep lifecycle coverage lands with the dedicated
 * payment/return contract tests.
 */
final class CommerceApiSmokeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
    }

    public function test_admin_can_read_payment_delivery_refund_and_return_surfaces(): void
    {
        $admin = $this->makeAdmin();

        $this->actingAs($admin)->getJson('/api/v1/admin/payments/methods')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/payments/intents')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/payments/transactions')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/refunds')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/returns')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/delivery/methods')->assertOk();
        $this->actingAs($admin)->getJson('/api/v1/admin/delivery/quotes')->assertOk();
    }

    public function test_customer_can_read_own_return_history(): void
    {
        $customer = $this->makeCustomer();

        $this->actingAs($customer)->getJson('/api/v1/account/returns')->assertOk();
    }

    public function test_customer_is_refused_on_admin_money_surfaces(): void
    {
        $customer = $this->makeCustomer();

        $this->actingAs($customer)->getJson('/api/v1/admin/payments/intents')->assertForbidden();
        $this->actingAs($customer)->postJson('/api/v1/admin/refunds', [])->assertForbidden();
    }

    public function test_unauthenticated_requests_are_refused(): void
    {
        $this->getJson('/api/v1/admin/payments/intents')->assertUnauthorized();
        $this->getJson('/api/v1/account/returns')->assertUnauthorized();
    }

    public function test_webhook_for_unknown_provider_is_not_registered(): void
    {
        $this->postJson('/api/v1/webhooks/payments/no_such_provider', [])
            ->assertNotFound();
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Commerce Admin',
            'email' => 'commerce-admin@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }

    private function makeCustomer(): User
    {
        return User::query()->create([
            'name' => 'Commerce Customer',
            'email' => 'commerce-customer@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
    }
}
