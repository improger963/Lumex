<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\TelegramCategory;
use App\Enums\TelegramEventType;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\PaginatedResource;
use App\Http\Resources\TelegramBindingResource;
use App\Models\TelegramBinding;
use App\Models\User;
use App\Services\Telegram\Bindings;
use App\Services\Telegram\BotApi;
use App\Services\Telegram\BotSetup;
use App\Services\Telegram\Recipients;
use App\Services\Telegram\SettingsService;
use App\Services\Telegram\TelegramApiException;
use App\Services\Telegram\TelegramConfig;
use App\Services\Telegram\TelegramTemplates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * The Telegram integration screen (Telegram Business Notification Center §5).
 *
 * Permission shape mirrors the notification ledger it sits beside: READING the
 * integration state, templates, bindings and delivery posture belongs to
 * whoever can read the outbox (`outbox` — managers hold it); WRITING
 * installation settings, template copy or unlinking another staff member is
 * `settings` (admin-only). A staff member may always manage their OWN chat —
 * issue a linking code, update their own preferences, unlink themselves, send
 * a test — which is the §4 minimum for recipients and needs no capability at
 * all beyond being an authenticated active account.
 *
 * Credentials never appear in any response: the status endpoint reports
 * whether they are PRESENT, never their values (§8). The admin-panel setup
 * verbs (token save/verify, webhook reconnect, disconnect) sit behind the
 * admin-only `telegram.credentials` capability — ordinary managers never hold
 * the bot's credentials.
 */
final class TelegramController extends Controller
{
    public function __construct(
        private readonly SettingsService $settings,
        private readonly Bindings $bindings,
        private readonly Recipients $recipients,
        private readonly TelegramTemplates $templates,
        private readonly BotApi $bot,
        private readonly BotSetup $setup,
    ) {}

    /** Integration status: runtime switches + credential posture (never values). */
    public function show(): JsonResponse
    {
        $row = $this->settings->current();
        $resolved = TelegramConfig::resolve();

        $categories = TelegramCategory::allEnabled();

        foreach ((array) ($row->categories ?? []) as $category => $enabled) {
            if (array_key_exists((string) $category, $categories)) {
                $categories[(string) $category] = (bool) $enabled;
            }
        }

        $botUsername = (string) ($row->bot_username ?? '') !== ''
            ? (string) $row->bot_username
            : (string) $resolved['botUsername'];

        return response()->json([
            'credentialsPresent' => TelegramConfig::credentialsPresent(),
            'live' => TelegramConfig::isLive(),
            'enabled' => (bool) $row->enabled,
            'botUsername' => $botUsername,
            'botName' => $row->bot_name !== null ? (string) $row->bot_name : null,
            'botId' => $row->bot_id !== null ? (int) $row->bot_id : null,
            'credentialsSource' => $row->credentials_source,
            'validationStatus' => (string) ($row->validation_status ?? 'unvalidated'),
            'lastValidationError' => $row->last_validation_error,
            'validatedAt' => $row->validated_at?->toIso8601String(),
            'webhookStatus' => (string) ($row->webhook_status ?? 'none'),
            'webhookUrl' => $row->webhook_url,
            'webhookLastError' => $row->webhook_last_error,
            'webhookVerifiedAt' => $row->webhook_verified_at?->toIso8601String(),
            'publicUrlAvailable' => TelegramConfig::publicWebhookUrl() !== null,
            'state' => BotSetup::integrationState($row, $resolved),
            'categories' => $categories,
            'summaryEnabled' => (bool) $row->summary_enabled,
            'summaryTime' => $row->effectiveSummaryTime(),
            'categoryCatalog' => TelegramCategory::values(),
            'eventTypes' => array_map(
                static fn (TelegramEventType $type): array => [
                    'key' => $type->value,
                    'category' => $type->category()->value,
                    'financial' => $type->financial(),
                ],
                TelegramEventType::cases(),
            ),
        ]);
    }

    /** Save a new bot token: validated with getMe BEFORE storage (§ setup). */
    public function saveCredentials(Request $request): JsonResponse
    {
        $data = $request->validate([
            'token' => ['required', 'string', 'max:200'],
        ]);

        /** @var User $actor */
        $actor = $request->user();

        return response()->json($this->setup->saveToken($data['token'], $actor));
    }

    /** Re-run the real credential check and refresh the webhook posture. */
    public function verifyCredentials(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        return response()->json($this->setup->verify($actor));
    }

    /** Re-register the webhook on Telegram's side (requires a public URL). */
    public function reconnectWebhook(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        return response()->json($this->setup->reconnectWebhook($actor));
    }

    /** Disconnect: webhook removed, credentials cleared, bindings revoked. */
    public function disconnectCredentials(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        return response()->json($this->setup->disconnect($actor));
    }

    /** Runtime switch update (kill switch, category defaults, summary schedule). */
    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'categories' => ['sometimes', 'array'],
            'summary_enabled' => ['sometimes', 'boolean'],
            'summary_time' => ['sometimes', 'nullable', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
        ]);

        /** @var User $actor */
        $actor = $request->user();

        $row = $this->settings->update($data, $actor);

        return response()->json([
            'enabled' => (bool) $row->enabled,
            'categories' => $row->categories ?? TelegramCategory::allEnabled(),
            'summaryEnabled' => (bool) $row->summary_enabled,
            'summaryTime' => $row->effectiveSummaryTime(),
        ]);
    }

    /** Every template an editor can open — stored copy over the fixture floor. */
    public function templates(): JsonResponse
    {
        return response()->json(
            array_map(
                function ($template): array {
                    return [
                        'key' => (string) $template->key,
                        'category' => (string) $template->category,
                        'title' => (array) $template->title,
                        'body' => (array) $template->body,
                        'variables' => (array) $template->variables,
                        'version' => (int) $template->version,
                        'updatedBy' => $template->updated_by,
                        'isDefault' => ! $template->exists,
                    ];
                },
                $this->templates->all(),
            ),
        );
    }

    /** Save one template's hy/ru copy (versioned optimistic lock). */
    public function updateTemplate(Request $request, string $key): JsonResponse
    {
        $type = TelegramEventType::tryFrom($key);

        if ($type === null) {
            throw new ApiException(
                statusCode: 404,
                errorCode: 'NOT_FOUND',
                message: "Telegram template '{$key}' does not exist",
            );
        }

        $data = $request->validate([
            'title.hy' => ['required', 'string', 'max:200'],
            'title.ru' => ['required', 'string', 'max:200'],
            'body.hy' => ['required', 'string', 'max:4000'],
            'body.ru' => ['required', 'string', 'max:4000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ]);

        /** @var User $actor */
        $actor = $request->user();

        $saved = $this->templates->save($type, $data, $actor);

        return response()->json([
            'key' => (string) $saved->key,
            'title' => (array) $saved->title,
            'body' => (array) $saved->body,
            'version' => (int) $saved->version,
            'updatedBy' => $saved->updated_by,
        ]);
    }

    /** Connected staff accounts (all bindings, with their owner). */
    public function bindings(): JsonResponse
    {
        $paginator = $this->recipients->query()->paginate(
            min(max((int) request()->input('pageSize', 25), 1), (int) config('lumex.pagination.max_per_page', 100)),
        )->withQueryString();

        return response()->json(
            PaginatedResource::encode($paginator, fn (TelegramBinding $binding): array => TelegramBindingResource::wire($binding)),
        );
    }

    /** Unlink another staff member's chat (admin action; audited). */
    public function revokeBinding(Request $request, string $binding): JsonResponse
    {
        $row = TelegramBinding::query()->where('uuid', $binding)->first();

        if ($row === null) {
            throw new ApiException(statusCode: 404, errorCode: 'NOT_FOUND', message: 'Binding not found');
        }

        /** @var User $actor */
        $actor = $request->user();

        return response()->json(TelegramBindingResource::wire($this->bindings->revoke($row, $actor)));
    }

    /**
     * Issue a single-use linking code for the CALLER's own account. The
     * plaintext exists once — in this response — and only its hash is stored;
     * the account must still be active and unblocked (§4).
     */
    public function issueCode(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        if (! $this->bindings->mayIssue($actor)) {
            throw new ApiException(statusCode: 403, errorCode: 'ACCOUNT_INACTIVE', message: 'Your account cannot issue linking codes');
        }

        $issued = $this->bindings->issueCode($actor);

        $row = $this->settings->current();
        $botUsername = (string) ($row->bot_username ?? '') !== ''
            ? (string) $row->bot_username
            : (string) config('lumex.communication.telegram.bot_username', '');

        return response()->json([
            'code' => $issued['code'],
            'expiresAt' => $issued['expires_at']->toIso8601String(),
            'botUsername' => $botUsername,
        ], 201);
    }

    /** The caller's own binding (or null — the screen's "not linked yet" state). */
    public function myBinding(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $binding = TelegramBinding::query()
            ->where('user_id', $actor->id)
            ->orderByRaw("status = 'active' DESC")
            ->orderByDesc('id')
            ->first();

        if ($binding === null) {
            // An unlinked account answers a literal JSON null — the screen's
            // "not linked yet" state is a fact, not an empty collection.
            $empty = new JsonResponse();
            $empty->setContent('null');

            return $empty;
        }

        return response()->json(TelegramBindingResource::wire($binding));
    }

    /** Update the caller's OWN binding preferences (categories, summary, locale). */
    public function updateMyPreferences(Request $request): JsonResponse
    {
        $data = $request->validate([
            'categories' => ['sometimes', 'array'],
            'summary_enabled' => ['sometimes', 'boolean'],
            'locale' => ['sometimes', 'string', 'in:hy,ru'],
        ]);

        /** @var User $actor */
        $actor = $request->user();

        $binding = TelegramBinding::query()
            ->where('user_id', $actor->id)
            ->where('status', TelegramBinding::STATUS_ACTIVE)
            ->first();

        if ($binding === null) {
            throw new ApiException(statusCode: 404, errorCode: 'NOT_FOUND', message: 'No linked chat for your account');
        }

        return response()->json(TelegramBindingResource::wire($this->bindings->updatePreferences($binding, $data, $actor)));
    }

    /** Unlink the caller's OWN chat — the staff-side counterpart of /disconnect (§5). */
    public function revokeMyBinding(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $binding = TelegramBinding::query()
            ->where('user_id', $actor->id)
            ->where('status', TelegramBinding::STATUS_ACTIVE)
            ->first();

        if ($binding === null) {
            throw new ApiException(statusCode: 404, errorCode: 'NOT_FOUND', message: 'No linked chat for your account');
        }

        return response()->json(TelegramBindingResource::wire($this->bindings->revoke($binding, $actor)));
    }

    /**
     * Send a REAL test message to the caller's own linked chat — an honest
     * round trip through the Bot API, never a simulated confirmation (§5).
     * A Telegram failure is reported as the failure it is.
     */
    public function sendTest(Request $request): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $binding = TelegramBinding::query()
            ->where('user_id', $actor->id)
            ->where('status', TelegramBinding::STATUS_ACTIVE)
            ->first();

        if ($binding === null) {
            throw new ApiException(statusCode: 400, errorCode: 'NO_BINDING', message: 'Link your chat first to send a test');
        }

        if (! SettingsService::credentialsPresent()) {
            throw new ApiException(statusCode: 400, errorCode: 'TELEGRAM_NOT_CONFIGURED', message: 'Telegram credentials are not configured');
        }

        try {
            $result = $this->bot->sendMessage(
                (string) $binding->chat_id,
                $this->templates->command('test', (string) $binding->locale),
            );
        } catch (TelegramApiException $e) {
            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: $e->getMessage());
        } catch (Throwable) {
            throw new ApiException(statusCode: 502, errorCode: 'TELEGRAM_ERROR', message: 'Telegram API call failed');
        }

        return response()->json([
            'delivered' => true,
            'messageId' => isset($result['message_id']) ? (int) $result['message_id'] : null,
        ]);
    }
}