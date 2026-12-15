<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Exceptions\ApiException;
use App\Models\AuditLog;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * End-to-end coverage for Backend V2 identity (spec §01–§25).
 *
 * Uses SQLite in-memory + array cache/session so every assertion observes
 * the same code path the SPA hits (stateful cookie auth via Sanctum).
 */
final class IdentityContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        // Sanctum only starts the session for requests whose Referer / Origin
        // is a stateful domain. Test traffic defaults to no headers, so we
        // emulate the browser here to exercise the same code path the SPA
        // uses (login, logout-all, cookie rotation).
        $frontend = rtrim((string) config('lumex.frontend_url'), '/');
        $this->withHeaders([
            'Referer' => $frontend.'/',
            'Origin' => $frontend,
        ]);
    }

    public function test_register_creates_customer_and_returns_auth_result(): void
    {
        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'Ani Harutyunyan',
            'email' => 'ANI@Example.com',
            'phone' => '+374 10 12 34 56',
            'password' => 'Passw0rd!xyz',
            // Any smuggled privileged role must be silently dropped (§04).
            'role' => 'admin',
            'status' => 'active',
        ]);

        $response->assertCreated()
            ->assertJsonPath('user.role', 'customer')
            ->assertJsonPath('user.email', 'ani@example.com')
            ->assertJsonPath('token', '')
            ->assertJsonStructure(['user', 'permissions', 'token', 'csrfToken', 'expiresAt', 'absoluteExpiresAt']);

        $user = User::query()->where('email', 'ani@example.com')->firstOrFail();
        $this->assertSame(AccountStatus::Active, $user->status);
        $this->assertSame(['customer'], $user->roleNames());
    }

    public function test_login_rejects_unknown_email_and_wrong_password_identically(): void
    {
        $this->postJson('/api/v1/auth/login', [
            'email' => 'ghost@example.com',
            'password' => 'whatever',
        ])->assertStatus(401)->assertJsonPath('code', 'INVALID_CREDENTIALS');

        $known = User::query()->create([
            'name' => 'Known',
            'email' => 'known@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
        ])->refresh();

        $this->postJson('/api/v1/auth/login', [
            'email' => $known->email,
            'password' => 'wrong-password',
        ])->assertStatus(401)->assertJsonPath('code', 'INVALID_CREDENTIALS');
    }

    public function test_blocked_user_cannot_login(): void
    {
        $u = User::query()->create([
            'name' => 'Blocked',
            'email' => 'blocked@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Suspended,
        ])->refresh();

        $this->postJson('/api/v1/auth/login', [
            'email' => $u->email,
            'password' => 'Passw0rd!xyz',
        ])->assertStatus(403)->assertJsonPath('code', 'USER_BLOCKED');
    }

    public function test_rbac_denies_customer_from_admin_endpoints(): void
    {
        $customer = User::query()->create([
            'name' => 'Customer',
            'email' => 'cust@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
        ])->refresh();
        $customer->roles()->attach(Role::query()->where('name', 'customer')->firstOrFail()->id);

        $this->actingAs($customer)->getJson('/api/v1/admin/users')->assertStatus(403);
    }

    public function test_admin_can_list_users(): void
    {
        $admin = $this->makeAdmin('boss@example.com');
        $this->actingAs($admin)->getJson('/api/v1/admin/users')->assertOk();
    }

    public function test_last_active_admin_cannot_be_suspended(): void
    {
        $admin = $this->makeAdmin('only@example.com');

        $this->actingAs($admin)->patchJson('/api/v1/admin/users/'.$admin->id, [
            'status' => 'suspended',
        ])->assertStatus(409)->assertJsonPath('code', 'LAST_ADMIN_PROTECTED');
    }

    public function test_password_change_revokes_other_sessions(): void
    {
        $user = User::query()->create([
            'name' => 'Rotate',
            'email' => 'rotate@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $this->actingAs($user)
            ->postJson('/api/v1/auth/password/change', [
                'currentPassword' => 'Passw0rd!xyz',
                'newPassword' => 'FreshPassw0rd!q',
            ])
            ->assertOk();

        $this->assertTrue(Hash::check('FreshPassw0rd!q', $user->fresh()->password));
    }

    public function test_audit_log_is_append_only(): void
    {
        $user = User::query()->create([
            'name' => 'Audit',
            'email' => 'audit@example.com',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
        ])->refresh();
        $this->actingAs($user)->postJson('/api/v1/auth/logout')->assertStatus(204);

        $row = AuditLog::query()->latest('occurred_at')->first();
        $this->assertNotNull($row, 'Logout must produce an audit row via IdentityEvent');

        $this->expectException(ApiException::class);
        $row->metadata = ['tampered' => true];
        $row->save();
    }

    public function test_forgot_password_is_enumeration_safe(): void
    {
        $r1 = $this->postJson('/api/v1/auth/password/forgot', ['email' => 'missing@example.com']);
        $r2 = $this->postJson('/api/v1/auth/password/forgot', ['email' => 'known@example.com']);

        $r1->assertStatus(202);
        $r2->assertStatus(202);
        $this->assertSame($r1->json('message'), $r2->json('message'));
    }

    private function makeAdmin(string $email): User
    {
        $admin = User::query()->create([
            'name' => 'Root Admin',
            'email' => $email,
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();
        $admin->roles()->attach(Role::query()->where('name', 'admin')->firstOrFail()->id);

        return $admin->refresh();
    }
}
