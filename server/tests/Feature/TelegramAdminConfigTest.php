<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\TelegramEventType;
use App\Models\AuditLog;
use App\Models\Permission;
use App\Models\Role;
use App\Models\TelegramBinding;
use App\Models\TelegramSettings;
use App\Models\User;
use App\Services\Telegram\Recipients;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Contract coverage for Telegram Dynamic Admin Configuration.
 *
 * An administrator must be able to configure the WHOLE integration from the
 * panel: token save (validated with a real getMe before anything is stored),
 * automatic webhook registration against a public HTTPS URL, verification,
 * reconnect and disconnect — while secrets stay encrypted at rest and never
 * appear in a response, a log or an audit row.
 *
 * Every assertion here is about honesty: an invalid token is refused and
 * stored nowhere, localhost never becomes a public webhook, a replaced bot
 * revokes stale bindings, and a disconnected install cannot be resurrected
 * by a leftover env token.
 *
 * No Armenian literal is typed in this file; copy lives in the JSON fixture
 * the TelegramTemplates service reads.
 */
final class TelegramAdminConfigTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN_A = '111111111:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

    private const TOKEN_B = '222222222:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        // Shipped default: env integration OFF, no credentials anywhere.
        config([
            'lumex.communication.telegram.enabled' => false,
            'lumex.communication.telegram.bot_token' => '',
            'lumex.communication.telegram.bot_username' => '',
            'lumex.communication.telegram.webhook_secret' => '',
            'lumex.communication.telegram.public_url' => '',
            'app.url' => 'http://localhost:8000',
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
        return $this->staff('cfg-admin-'.substr(uniqid(), -4), [], 'admin');
    }

    private function manager(): User
    {
        return $this->staff('cfg-manager-'.substr(uniqid(), -4), ['outbox']);
    }

    private function bind(User $user, string $chatId = '555000111', ?int $botId = null): TelegramBinding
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
            'bot_id' => $botId,
            'linked_at' => now(),
        ]);
    }

    /** Default Bot API fakes: a healthy getMe, webhook calls succeed. */
    private function fakeBot(int $botId = 777000111, string $username = 'lumex_ops_bot'): void
    {
        Http::fake([
            '*/getMe' => Http::response(['ok' => true, 'result' => [
                'id' => $botId,
                'username' => $username,
                'first_name' => 'Lumex Ops',
            ]]),
            '*/setWebhook' => Http::response(['ok' => true, 'result' => true]),
            '*/deleteWebhook' => Http::response(['ok' => true, 'result' => true]),
            '*/getWebhookInfo' => Http::response(['ok' => true, 'result' => ['url' => '', 'pending_update_count' => 0]]),
        ]);
    }

    /* ------------------------------------------------------ PERMISSIONING */

    /**
     * Credential management is an explicitly authorized admin's job: a manager
     * may READ the integration state but never holds the bot's credentials.
     */
    public function test_credential_management_is_admin_only(): void
    {
        $this->fakeBot();

        $this->actingAs($this->manager())
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertForbidden();

        $this->actingAs($this->manager())
            ->getJson('/api/v1/admin/telegram/settings')
            ->assertOk();
    }

    /* ----------------------------------------------------- TOKEN VALIDATION */

    /** A malformed token is refused by shape — Telegram is never called. */
    public function test_malformed_token_is_rejected_without_touching_telegram(): void
    {
        Http::fake();

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => 'not-a-token'])
            ->assertStatus(400)
            ->assertJsonPath('code', 'INVALID_TOKEN_FORMAT');

        Http::assertNothingSent();
    }

    /**
     * An invalid token never replaces anything: getMe refuses it, the store
     * keeps zero secret material and the screen stays "not configured".
     */
    public function test_invalid_token_is_never_stored(): void
    {
        Http::fake([
            '*/getMe' => Http::response(['ok' => false, 'error_code' => 401, 'description' => 'Unauthorized'], 401),
        ]);

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertStatus(400)
            ->assertJsonPath('code', 'INVALID_TOKEN');

        $row = TelegramSettings::query()->first();
        $this->assertNull($row?->bot_token_cipher);

        $this->actingAs($this->admin())
            ->getJson('/api/v1/admin/telegram/settings')
            ->assertOk()
            ->assertJsonPath('credentialsPresent', false)
            ->assertJsonPath('state', 'notConfigured');
    }

    /* ------------------------------------------------ LOCALHOST DEVELOPMENT */

    /**
     * Local development: the validated configuration is stored ENCRYPTED, the
     * state is honestly "awaiting public HTTPS URL" and no webhook is ever
     * registered against localhost.
     */
    public function test_localhost_install_awaits_public_https_url(): void
    {
        $this->fakeBot();
        $admin = $this->admin();

        $response = $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk()
            ->assertJsonPath('credentialsPresent', true)
            ->assertJsonPath('validationStatus', 'valid')
            ->assertJsonPath('webhookStatus', 'awaiting_url')
            ->assertJsonPath('state', 'awaitingPublicHttpsUrl')
            ->assertJsonPath('publicUrlAvailable', false)
            ->assertJsonPath('botUsername', 'lumex_ops_bot')
            ->assertJsonPath('botName', 'Lumex Ops')
            ->assertJsonPath('botId', 777000111);

        // The secret never travels back to the browser.
        $this->assertStringNotContainsString(self::TOKEN_A, $response->getContent());

        $row = TelegramSettings::query()->firstOrFail();
        $this->assertNotNull($row->bot_token_cipher);
        $this->assertStringNotContainsString(self::TOKEN_A, (string) $row->bot_token_cipher);
        $this->assertSame(self::TOKEN_A, Crypt::decryptString((string) $row->bot_token_cipher));
        $this->assertSame('database', $row->credentials_source);

        // setWebhook was NEVER called — localhost is not a public webhook.
        Http::assertNotSent(fn ($request) => str_contains($request->url(), 'setWebhook'));

        // The audit row exists and carries no secret value.
        $audit = AuditLog::query()->where('event', 'telegram.credentials.saved')->firstOrFail();
        $this->assertStringNotContainsString(self::TOKEN_A, json_encode($audit->metadata));
        $this->assertSame(777000111, $audit->metadata['botId']);
    }

    /* ------------------------------------------------ PUBLIC HTTPS WEBHOOK */

    /**
     * With a public HTTPS origin the save registers the webhook AND verifies
     * it through getWebhookInfo — the "connected" state is observed, never
     * claimed.
     */
    public function test_public_https_url_registers_and_verifies_the_webhook(): void
    {
        config(['app.url' => 'https://shop.example.com']);
        $expectedUrl = 'https://shop.example.com/api/v1/webhooks/telegram';

        Http::fake([
            '*/getMe' => Http::response(['ok' => true, 'result' => [
                'id' => 777000111, 'username' => 'lumex_ops_bot', 'first_name' => 'Lumex Ops',
            ]]),
            '*/setWebhook' => Http::response(['ok' => true, 'result' => true]),
            '*/getWebhookInfo' => Http::response(['ok' => true, 'result' => ['url' => $expectedUrl, 'pending_update_count' => 0]]),
        ]);

        $this->actingAs($this->admin())
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk()
            ->assertJsonPath('webhookStatus', 'registered')
            ->assertJsonPath('webhookUrl', $expectedUrl)
            ->assertJsonPath('state', 'connected')
            ->assertJsonPath('publicUrlAvailable', true);

        // The registration carried the freshly generated secret token.
        Http::assertSent(function ($request) use ($expectedUrl) {
            if (! str_contains($request->url(), 'setWebhook')) {
                return false;
            }

            $payload = $request->data();

            return ($payload['url'] ?? '') === $expectedUrl
                && is_string($payload['secret_token'] ?? null)
                && strlen((string) $payload['secret_token']) === 64;
        });
    }

    /** Reconnect refuses honestly when no public URL exists. */
    public function test_reconnect_without_public_url_refuses(): void
    {
        $this->fakeBot();
        $admin = $this->admin();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/webhook/reconnect')
            ->assertStatus(400)
            ->assertJsonPath('code', 'NO_PUBLIC_URL');
    }

    /* --------------------------------------------------- BOT REPLACEMENT */

    /**
     * Replacing the bot: the OLD webhook is removed (best effort) and — because
     * the bot IDENTITY changed — every staff binding is revoked so staff must
     * relink through the new bot. A working credential is never swapped for a
     * different, unverified identity silently.
     */
    public function test_replacing_the_bot_cleans_up_and_requires_relinking(): void
    {
        Http::fake(function ($request) {
            $url = (string) $request->url();

            if (str_contains($url, '/getMe')) {
                $id = str_contains($url, self::TOKEN_A) ? 111111111 : 222222222;

                return Http::response(['ok' => true, 'result' => [
                    'id' => $id, 'username' => 'bot_'.$id, 'first_name' => 'Bot '.$id,
                ]]);
            }

            if (str_contains($url, '/getWebhookInfo')) {
                return Http::response(['ok' => true, 'result' => ['url' => '', 'pending_update_count' => 0]]);
            }

            return Http::response(['ok' => true, 'result' => true]);
        });

        $admin = $this->admin();
        $staff = $this->manager();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk()
            ->assertJsonPath('botId', 111111111);

        $binding = $this->bind($staff, '555000111', 111111111);

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_B])
            ->assertOk()
            ->assertJsonPath('botId', 222222222);

        // The old bot's webhook was removed before the replacement landed.
        Http::assertSent(fn ($request) => str_contains($request->url(), 'deleteWebhook')
            && str_contains($request->url(), self::TOKEN_A));

        // The old identity's binding is revoked — staff must relink.
        $this->assertSame(TelegramBinding::STATUS_REVOKED, $binding->fresh()->status);

        $audit = AuditLog::query()->where('event', 'telegram.credentials.saved')->latest('id')->firstOrFail();
        $this->assertTrue($audit->metadata['identityChanged']);
        $this->assertSame(1, $audit->metadata['revokedBindings']);
        $this->assertStringNotContainsString(self::TOKEN_B, json_encode($audit->metadata));
    }

    /* ---------------------------------------------------------- VERIFICATION */

    /**
     * Verification is a real round trip: when getMe later refuses the stored
     * credentials, the failure is RECORDED (state "invalid credentials") and
     * surfaced as a named error — never hidden behind a success.
     *
     * One closure fake for the whole test (stubs accumulate per test, so a
     * second Http::fake() would not replace the first).
     */
    public function test_verify_records_invalid_credentials_honestly(): void
    {
        $getMeFails = false;

        Http::fake(function ($request) use (&$getMeFails) {
            if (str_contains((string) $request->url(), '/getMe')) {
                return $getMeFails
                    ? Http::response(['ok' => false, 'error_code' => 401, 'description' => 'Unauthorized'], 401)
                    : Http::response(['ok' => true, 'result' => [
                        'id' => 777000111, 'username' => 'lumex_ops_bot', 'first_name' => 'Lumex Ops',
                    ]]);
            }

            if (str_contains((string) $request->url(), '/getWebhookInfo')) {
                return Http::response(['ok' => true, 'result' => ['url' => '', 'pending_update_count' => 0]]);
            }

            return Http::response(['ok' => true, 'result' => true]);
        });

        $admin = $this->admin();

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk();

        $getMeFails = true;

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/verify')
            ->assertStatus(502)
            ->assertJsonPath('code', 'TELEGRAM_ERROR');

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/telegram/settings')
            ->assertOk()
            ->assertJsonPath('validationStatus', 'invalid')
            ->assertJsonPath('state', 'invalidCredentials');
    }

    /* ------------------------------------------------------------ DISCONNECT */

    /**
     * Disconnect removes the webhook, revokes every binding and locks the env
     * fallback OUT: a leftover TELEGRAM_BOT_TOKEN can never silently
     * reactivate a disconnected installation.
     */
    public function test_disconnect_locks_out_env_fallback_and_revokes_bindings(): void
    {
        $this->fakeBot();
        $admin = $this->admin();
        $staff = $this->manager();

        // A legacy env install ALSO exists — the strongest lock-out test.
        config([
            'lumex.communication.telegram.enabled' => true,
            'lumex.communication.telegram.bot_token' => '999999999:ENVSHOULDNOTWORKENVSHOULDNOTWORK',
        ]);

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_A])
            ->assertOk();

        $binding = $this->bind($staff, '555000222', 111111111);

        $this->actingAs($admin)
            ->deleteJson('/api/v1/admin/telegram/credentials')
            ->assertOk()
            ->assertJsonPath('disconnected', true)
            ->assertJsonPath('revokedBindings', 1);

        Http::assertSent(fn ($request) => str_contains($request->url(), 'deleteWebhook'));
        $this->assertSame(TelegramBinding::STATUS_REVOKED, $binding->fresh()->status);

        $this->actingAs($admin)
            ->getJson('/api/v1/admin/telegram/settings')
            ->assertOk()
            ->assertJsonPath('credentialsPresent', false)
            ->assertJsonPath('live', false)
            ->assertJsonPath('credentialsSource', 'none')
            ->assertJsonPath('state', 'notConfigured');
    }

    /* ------------------------------------------------------ STALE BINDINGS */

    /**
     * The delivery-time guard: a binding linked through an OLDER bot identity
     * is never eligible, so a queued message can never be delivered by a
     * replacement bot to a stale chat.
     */
    public function test_binding_of_a_replaced_bot_is_not_eligible(): void
    {
        $this->fakeBot(botId: 222222222, username: 'new_bot');
        $admin = $this->admin();
        // DailySummary requires the dashboard capability — the stale/currency
        // split below must be decided by the BOT identity, not by RBAC.
        $staff = $this->staff('cfg-stale-'.substr(uniqid(), -4), ['outbox', 'dashboard']);

        $this->actingAs($admin)
            ->postJson('/api/v1/admin/telegram/credentials', ['token' => self::TOKEN_B])
            ->assertOk();

        // A legacy binding stamped with the OLD bot id (as a pre-replacement
        // queue row would carry).
        $stale = $this->bind($staff, '555000333', 111111111);
        $current = $this->bind($staff, '555000444', 222222222);

        $recipients = $this->app->make(Recipients::class);
        $type = TelegramEventType::DailySummary; // null capability — any active staff

        $this->assertFalse($recipients->eligible($stale, $type));
        $this->assertTrue($recipients->eligible($current, $type));
    }
}
