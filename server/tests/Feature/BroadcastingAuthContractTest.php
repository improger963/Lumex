<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Reverb private-channel authorization contract (`POST /broadcasting/auth`).
 *
 * The SPA subscribes to `private-admin` / `private-customer.{id}` /
 * `private-chat.{uuid}` through Reverb, and every subscribe is authorized by
 * this endpoint against the Sanctum session cookie plus the `X-CSRF-TOKEN`
 * header (routes/channels.php). The browser calls it cross-origin
 * (localhost:3000 → localhost:8000), so the OPTIONS preflight must carry the
 * credentialed CORS allowlist — a preflight without
 * Access-Control-Allow-Origin blocks every subscribe before the session is
 * ever consulted.
 */
final class BroadcastingAuthContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        // phpunit.xml pins BROADCAST_CONNECTION=null, and the null (and log)
        // broadcasters have an empty auth() — /broadcasting/auth answers with
        // an empty body instead of running routes/channels.php. The `reverb`
        // connection is the production driver: it runs the same channel
        // authorization and signs the socket response locally (HMAC in
        // pusher-php-server), so no socket or network is opened here.
        config(['broadcasting.default' => 'reverb']);

        // The channels file was required at app boot while the default driver
        // was still `null`, so its definitions never reached the reverb
        // connection. Re-require it now that reverb is the default; channel
        // keys overwrite, so no duplicates accumulate.
        require base_path('routes/channels.php');
    }

    public function test_staff_can_authorize_the_private_admin_channel(): void
    {
        $response = $this->actingAs($this->makeAdmin())
            ->postJson('/broadcasting/auth', [
                'channel_name' => 'private-admin',
                'socket_id' => '1234.5678',
            ])
            ->assertOk()
            ->assertJsonStructure(['auth']);

        $this->assertNotSame('', $response->json('auth'));
    }

    public function test_customer_can_authorize_their_own_topic_and_not_another(): void
    {
        $customer = $this->makeCustomer();
        $other = $this->makeCustomer();

        $this->actingAs($customer)
            ->postJson('/broadcasting/auth', [
                'channel_name' => "private-customer.{$customer->id}",
                'socket_id' => '1234.5678',
            ])
            ->assertOk()
            ->assertJsonStructure(['auth']);

        $this->actingAs($customer)
            ->postJson('/broadcasting/auth', [
                'channel_name' => "private-customer.{$other->id}",
                'socket_id' => '1234.5678',
            ])
            ->assertForbidden();
    }

    public function test_guest_cannot_authorize_any_private_channel(): void
    {
        // A guarded private channel with no session user is denied by the
        // broadcaster (AccessDeniedHttpException) — the subscription never
        // reaches the socket, which is the security contract that matters.
        $this->postJson('/broadcasting/auth', [
            'channel_name' => 'private-admin',
            'socket_id' => '1234.5678',
        ])->assertForbidden();
    }

    public function test_options_preflight_is_credentialed_for_the_spa_origin(): void
    {
        $response = $this->options('/broadcasting/auth', [
            'Origin' => 'http://localhost:3000',
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'content-type,x-csrf-token',
        ]);

        $response->assertHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
        $response->assertHeader('Access-Control-Allow-Credentials', 'true');
    }

    private function makeAdmin(): User
    {
        $admin = User::query()->create([
            'name' => 'Test Admin',
            'email' => 'admin-'.uniqid().'@example.com',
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
            'name' => 'Test Customer',
            'email' => 'customer-'.uniqid().'@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
    }
}
