<?php

namespace App\Services\Telegram;

use App\Http\Controllers\Api\V1\TelegramWebhookController;
use App\Models\TelegramBinding;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Routes VERIFIED Telegram webhook updates (Telegram Business Notification
 * Center §4).
 *
 * The caller ({@see TelegramWebhookController})
 * has already checked the shared-secret header, so the chat identity in the
 * update is the only identity trusted here — nothing caller-supplied outside
 * the verified update is ever believed.
 *
 * Supported commands: /start, /connect <code>, /status, /disconnect, /help.
 * Replies are operational copy from the committed fixture (never event
 * templates), in the binding's own locale when one exists. A chat that is not
 * linked receives no proactive reply to plain text: the bot only answers
 * commands, so it cannot be used as a messaging channel by strangers.
 *
 * Every failure inside a handler is swallowed and logged — the webhook must
 * always answer Telegram with 200 (the controller's job) so a processing
 * glitch never turns into a delivery retry storm (§6).
 */
final class WebhookHandler
{
    public function __construct(
        private readonly BotApi $bot,
        private readonly Bindings $bindings,
        private readonly TelegramTemplates $templates,
    ) {}

    /**
     * @param  array<string, mixed>  $update  the verified update object
     */
    public function handle(array $update): void
    {
        $message = $update['message'] ?? null;

        if (! is_array($message)) {
            return; // edited messages, callbacks, channel posts: nothing to route
        }

        $chat = $message['chat'] ?? null;
        $text = trim((string) ($message['text'] ?? ''));

        if (! is_array($chat) || ! isset($chat['id']) || $text === '' || ! str_starts_with($text, '/')) {
            return;
        }

        $chatId = (string) $chat['id'];
        $binding = TelegramBinding::query()->where('chat_id', $chatId)->first();
        $locale = $binding !== null ? (string) $binding->locale : 'hy';

        if ($binding !== null) {
            $binding->last_inbound_at = Carbon::now();
            $binding->save();
        }

        // Strip a bot-username suffix (`/connect@lumex_bot`) and split args.
        $parts = preg_split('/\s+/', $text, 2) ?: [];
        $command = strtolower((string) preg_replace('/@\w+$/', '', (string) ($parts[0] ?? '')));
        $args = trim((string) ($parts[1] ?? ''));

        try {
            match ($command) {
                '/start' => $this->reply($chatId, $this->templates->command('start', $locale)),
                '/help' => $this->reply($chatId, $this->templates->command('help', $locale)),
                '/connect' => $this->handleConnect($chatId, $chat, $args, $locale),
                '/status' => $this->handleStatus($chatId, $binding, $locale),
                '/disconnect' => $this->handleDisconnect($chatId, $binding, $locale),
                default => $this->reply($chatId, $this->templates->command('help', $locale)),
            };
        } catch (Throwable $e) {
            // Never let a command glitch surface to Telegram as an error; the
            // log line is the loud part.
            report($e);
        }
    }

    /**
     * @param  array<string, mixed>  $chat
     */
    private function handleConnect(string $chatId, array $chat, string $code, string $locale): void
    {
        if ($code === '') {
            $this->reply($chatId, $this->templates->command('connect_usage', $locale));

            return;
        }

        $binding = $this->bindings->consumeCode($code, $chat);

        $this->reply($chatId, $binding !== null
            ? $this->templates->command('connected', $locale)
            : $this->templates->command('link_failed', $locale));
    }

    private function handleStatus(string $chatId, ?TelegramBinding $binding, string $locale): void
    {
        if ($binding === null || $binding->status !== TelegramBinding::STATUS_ACTIVE) {
            $this->reply($chatId, $this->templates->command('not_linked', $locale));

            return;
        }

        $text = str_replace(
            '{name}',
            (string) ($binding->user?->name ?? ''),
            $this->templates->command('status_linked', $locale),
        );

        $this->reply($chatId, $text);
    }

    private function handleDisconnect(string $chatId, ?TelegramBinding $binding, string $locale): void
    {
        if ($binding === null || $binding->status !== TelegramBinding::STATUS_ACTIVE) {
            $this->reply($chatId, $this->templates->command('not_linked', $locale));

            return;
        }

        $this->bindings->revoke($binding);
        $this->reply($chatId, $this->templates->command('disconnected', $locale));
    }

    private function reply(string $chatId, string $text): void
    {
        if ($chatId === '' || trim($text) === '') {
            return;
        }

        $this->bot->sendMessage($chatId, $text);
    }
}
