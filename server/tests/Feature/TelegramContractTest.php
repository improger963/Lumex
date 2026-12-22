<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Models\Permission;
use App\Models\Role;
use App\Models\TelegramBinding;
use App\Models\User;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Contract coverage for the Telegram integration screen (BUG-003).
 *
 * The screen is an OPERATOR'S PREPARATION surface: an install with no bot
 * token, a disabled kill switch or zero linked staff must still answer every
 * read honestly — a truthful "not configured" state, never HTTP 500. Only the
 * actions that need a live Bot API round trip (the test message, webhook
 * ingress) may refuse, and they refuse with a named error code, not a crash.
 *
 * No Armenian literal is typed in this file; copy lives in the JSON fixture
 * the TelegramTemplates service reads.
 */
final class TelegramContractTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        // The shipped default: the integration is OFF and no credentials exist.
        config([
            'lumex.communication.telegram.enabled' => false,
            'lumex.communication.telegram.bot_token' => '',
            'lumex.communication.telegram.bot_username' => '',
            'lumex.communication.telegram.webhook_secret' => '',
        ]);
    }

    /* ------------------------------------------------------------ fixtures */

    /**
     * @param  list<string>  $permissions
     */
    private function staff(string $name, array $permissions = [], ?string $roleName = null): User
    {
        $role = $roleName !== null
            ? Role::query()->where('name', $roleName)->firstOrFail()
            : Role::query()->create([
                'name' => $name,
                'label' => ucfirst($name),
                'description' => 'Test role',
            ]);

        if ($roleName === null) {
            $role->permissions()->sync(
                Permission::query()->whereIn('name', $permissions)->pluck('id')->all()
            );
        }

        $user = User::query()->create([
            'name' => $name,
            'email' => $name.':'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $user->roles()->attach($role->id);

        return $user->refresh();
    }

    private function admin(): User
    {
        return $this->staff('tg-admin-'.substr(uniqid(), -4), [], 'admin');
    }

    private function manager(): User
    {
        return $this->staff('tg-manager-'.substr(uniqid(), -4), ['outbox']);
    }

    private function bind(User $user, string $chatId = '555000111'): TelegramBinding
    {
        return TelegramBinding::query()->create([
            'user_id' => $user->id,
            'chat_id' => $chatId,
            'username' => 'tg.staff',
            'first_name' => 'Staff',
            'locale' => 'hy',
            'categories' => null,
            'summary_enabled' => true,
            'status' => TelegramBinding::STATUS_ACTIVE,
            'linked_at' => now(),
        ]);
    }

    private function configureBot(): void
    {
        config([
            'lumex.communication.telegram.enabled' => true,
            'lumex.communication.telegram.bot_token' => '123456:TEST-TOKEN',
            'lumex.communication.telegram.bot_username' => 'lumex_ops_bot',
        ]);
    }

    /* ------------------------------------------------- UNCONFIGURED READS */

    /**
     * BUG-003 core: with no credentials, no bot and no linked staff, every
     * read the page makes must answer 200 with an honest "not configured"
     * posture — the four requests that used to 500 on a missing schema.
     */
    public function test_unconfigured_installation_answers_every_read_honestly(): void
    {
        $admin = $this->admin();

        $settings = $this->actingAs($admin)->getJson('/api/v1/admin/telegram/settings');
        $settings->assertOk()
            ->assertJsonPath('credentialsPresent', false)
            ->assertJsonPath('live', false)
            ->assertJsonPath('botUsername', '')
            ->assertJsonCount(13, 'eventTypes')
            ->assertJsonCount(8, 'categoryCatalog');

        $templates = $this->actingAs($admin)->getJson('/api/v1/admin/telegram/templates');
        $templates->assertOk()->assertJsonCount(13)
            ->assertJsonPath('0.isDefault', true);

        $bindings = $this->actingAs($admin)->getJson('/api/v1/admin/telegram/bindings');
        $bindings->assertOk()->assertJsonPath('items', []);

        $myBinding = $this->actingAs($admin)->getJson('/api/v1/admin/telegram/my-binding');
        $myBinding->assertOk();
        // The unlinked state is a literal JSON null (TestResponse::json() cannot
        // decode a null body, so the raw content is asserted directly).
        $this->assertSame('null', $myBinding->getContent());
    }

    /** A manager holds `outbox` only — reads work, installation writes do not. */
    public function test_manager_reads_the_integration_without_settings_capability(): void
    {
        $manager = $this->manager();

        $this->actingAs($manager)->getJson('/api/v1/admin/telegram/settings')->assertOk();
        $this->actingAs($manager)->getJson('/api/v1/admin/telegram/templates')->assertOk();
        $this->actingAs($manager)->getJson('/api/v1/admin/telegram/bindings')->assertOk();

        $this->actingAs($manager)->putJson('/api/v1/admin/telegram/settings', ['enabled' => false])->assertForbidden();
        $this->actingAs($manager)
            ->putJson('/api/v1/admin/telegram/templates/order_new', [
                'title' => ['hy' => 'x', 'ru' => 'x'],
                'body' => ['hy' => 'y', 'ru' => 'y'],
            ])
            ->assertForbidden();
    }

    /* --------------------------------------------------- UNCONFIGURED ACTIONS */

    /** The test message is the only action that needs a live bot — it refuses by name. */
    public function test_unconfigured_installation_refuses_delivery_without_a_500(): void
    {
        $staff = $this->manager();

        // No linked chat at all: preparation state, honest refusal.
        $this->actingAs($staff)->postJson('/api/v1/admin/telegram/test')
            ->assertStatus(400)
            ->assertJsonPath('code', 'NO_BINDING');

        // Chat linked but no credentials: still a named error, never a crash.
        $this->bind($staff);
        $this->actingAs($staff)->postJson('/api/v1/admin/telegram/test')
            ->assertStatus(400)
            ->assertJsonPath('code', 'TELEGRAM_NOT_CONFIGURED');
    }

    /** Any authenticated active staff member may issue their own linking code. */
    public function test_staff_issue_a_single_use_code_and_own_chat_endpoints_stay_honest(): void
    {
        $staff = $this->manager();

        $issued = $this->actingAs($staff)->postJson('/api/v1/admin/telegram/codes');
        $issued->assertCreated()
            ->assertJsonPath('botUsername', '');
        $this->assertNotSame('', (string) $issued->json('code'));

        // Own-chat writes without a binding refuse by name, not by crash.
        $this->actingAs($staff)->putJson('/api/v1/admin/telegram/my-binding', ['locale' => 'ru'])
            ->assertStatus(404)
            ->assertJsonPath('code', 'NOT_FOUND');
        $this->actingAs($staff)->deleteJson('/api/v1/admin/telegram/my-binding')
            ->assertStatus(404)
            ->assertJsonPath('code', 'NOT_FOUND');
    }

    /* --------------------------------------------------------- OWN-CHAT FLOW */

    public function test_staff_can_update_preferences_and_unlink_their_own_chat(): void
    {
        $staff = $this->manager();
        $binding = $this->bind($staff);

        $updated = $this->actingAs($staff)->putJson('/api/v1/admin/telegram/my-binding', [
            'locale' => 'ru',
            'summary_enabled' => false,
            'categories' => ['orders' => false],
        ]);
        $updated->assertOk()
            ->assertJsonPath('locale', 'ru')
            ->assertJsonPath('summaryEnabled', false);

        $revoked = $this->actingAs($staff)->deleteJson('/api/v1/admin/telegram/my-binding');
        $revoked->assertOk()->assertJsonPath('status', 'revoked');

        $this->assertNotNull($binding->refresh()->revoked_at);
    }

    public function test_admin_can_revoke_another_staff_binding(): void
    {
        $admin = $this->admin();
        $staff = $this->manager();
        $binding = $this->bind($staff);

        $this->actingAs($admin)
            ->deleteJson('/api/v1/admin/telegram/bindings/'.$binding->uuid)
            ->assertOk()
            ->assertJsonPath('status', 'revoked');

        $this->actingAs($admin)
            ->deleteJson('/api/v1/admin/telegram/bindings/00000000-0000-4000-8000-000000000000')
            ->assertStatus(404);
    }

    /* ------------------------------------------------------ INSTALLATION WRITES */

    public function test_admin_can_toggle_the_kill_switch_and_summary_schedule(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson('/api/v1/admin/telegram/settings', [
            'enabled' => false,
            'summary_time' => '10:30',
        ])->assertOk()
            ->assertJsonPath('enabled', false)
            ->assertJsonPath('summaryTime', '10:30');

        $this->actingAs($admin)->putJson('/api/v1/admin/telegram/settings', [
            'summary_time' => '25:99',
        ])->assertStatus(422);
    }

    public function test_template_save_bumps_the_version_and_refuses_a_stale_editor(): void
    {
        $admin = $this->admin();

        $first = $this->actingAs($admin)->putJson('/api/v1/admin/telegram/templates/order_new', [
            'title' => ['hy' => 'Title HY', 'ru' => 'Title RU'],
            'body' => ['hy' => 'Body HY', 'ru' => 'Body RU'],
            'expectedVersion' => 1,
        ]);
        $first->assertOk()->assertJsonPath('version', 2);

        $this->actingAs($admin)->putJson('/api/v1/admin/telegram/templates/order_new', [
            'title' => ['hy' => 'Title HY', 'ru' => 'Title RU'],
            'body' => ['hy' => 'Body HY', 'ru' => 'Body RU'],
            'expectedVersion' => 1,
        ])->assertStatus(409)
            ->assertJsonPath('code', 'VERSION_CONFLICT');

        $this->actingAs($admin)->putJson('/api/v1/admin/telegram/templates/no_such_event', [
            'title' => ['hy' => 'x', 'ru' => 'x'],
            'body' => ['hy' => 'y', 'ru' => 'y'],
        ])->assertStatus(404);
    }

    /* ------------------------------------------------------------ CONFIGURED STATE */

    /** With credentials present the status flips to live and the test really sends. */
    public function test_configured_installation_reports_live_and_delivers_a_real_test(): void
    {
        $this->configureBot();
        Http::fake([
            '*api.telegram.org*' => Http::response(['ok' => true, 'result' => ['message_id' => 42]], 200),
        ]);

        $admin = $this->admin();
        $this->actingAs($admin)->getJson('/api/v1/admin/telegram/settings')
            ->assertOk()
            ->assertJsonPath('credentialsPresent', true)
            ->assertJsonPath('live', true)
            ->assertJsonPath('botUsername', 'lumex_ops_bot');

        $staff = $this->manager();
        $this->bind($staff);

        $this->actingAs($staff)->postJson('/api/v1/admin/telegram/test')
            ->assertOk()
            ->assertJsonPath('delivered', true)
            ->assertJsonPath('messageId', 42);

        Http::assertSent(fn ($request) => str_contains($request->url(), 'sendMessage'));
    }

    /** A Bot API failure is reported as the failure it is — never a fake success. */
    public function test_a_bot_api_failure_surfaces_as_a_named_error(): void
    {
        $this->configureBot();
        Http::fake([
            '*api.telegram.org*' => Http::response(['ok' => false, 'description' => 'Bad Gateway'], 502),
        ]);

        $staff = $this->manager();
        $this->bind($staff);

        $this->actingAs($staff)->postJson('/api/v1/admin/telegram/test')
            ->assertStatus(502)
            ->assertJsonPath('code', 'TELEGRAM_ERROR');
    }

    /* ------------------------------------------------------------------ WEBHOOK */

    public function test_webhook_refuses_every_update_without_a_verified_secret(): void
    {
        // Secret unset: unverifiable ingress is no ingress.
        $this->postJson('/api/v1/webhooks/telegram', [
            'message' => ['chat' => ['id' => 1], 'text' => '/help'],
        ])->assertForbidden();

        // Secret set, header missing or wrong: still refused.
        config(['lumex.communication.telegram.webhook_secret' => 's3cr3t']);

        $this->postJson('/api/v1/webhooks/telegram', [
            'message' => ['chat' => ['id' => 1], 'text' => '/help'],
        ])->assertForbidden();

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 'wrong')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => ['chat' => ['id' => 1], 'text' => '/help'],
            ])
            ->assertForbidden();
    }

    public function test_a_verified_update_is_answered_with_ok(): void
    {
        config(['lumex.communication.telegram.webhook_secret' => 's3cr3t']);
        Http::fake([
            '*api.telegram.org*' => Http::response(['ok' => true, 'result' => ['message_id' => 1]], 200),
        ]);

        $this->withHeader('X-Telegram-Bot-Api-Secret-Token', 's3cr3t')
            ->postJson('/api/v1/webhooks/telegram', [
                'message' => [
                    'chat' => ['id' => 777, 'type' => 'private'],
                    'from' => ['id' => 888, 'language_code' => 'hy'],
                    'text' => '/help',
                ],
            ])
            ->assertOk()
            ->assertJsonPath('ok', true);
    }
}
