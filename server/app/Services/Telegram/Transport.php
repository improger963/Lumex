<?php

namespace App\Services\Telegram;

use App\Enums\TelegramEventType;
use App\Models\OutboxMessage;
use App\Models\TelegramBinding;
use App\Services\Communication\Outbox;

/**
 * The telegram leg of the outbox transport (Telegram Business Notification
 * Center §4/§6).
 *
 * Called by {@see Outbox::send()} for rows whose
 * channel is `telegram`. Two responsibilities, in this order:
 *
 *  1. RE-CHECK eligibility at the moment of sending — the same gate the
 *     recipient was selected by ({@see Recipients::eligible()}), re-run now.
 *     A binding revoked, an account suspended, a capability removed or a
 *     category switched off after the event fired all park the row here, so a
 *     protected notification never reaches a chat that no longer may see it.
 *  2. Deliver via {@see BotApi::sendMessage()} and return Telegram's own
 *     message id, which the outbox stores as `transport_message_id`. A
 *     network/rate failure throws {@see TelegramApiException}; the outbox's
 *     bounded retry curve takes it from there.
 *
 * `sent` is written by the outbox ONLY from this method's acceptance — the
 * transport never marks anything delivered itself.
 */
final class Transport
{
    public function __construct(
        private readonly BotApi $bot,
        private readonly Recipients $recipients,
    ) {}

    /**
     * @return string|null Telegram's message id, when it gave one
     */
    public function deliver(OutboxMessage $message): ?string
    {
        $type = $message->template_key;

        if (! $type instanceof TelegramEventType) {
            // A telegram row always carries a TelegramEventType template_key;
            // anything else is data corruption, not a retryable failure.
            throw new TelegramApiException('Outbox telegram row has no Telegram event type.');
        }

        $binding = TelegramBinding::query()->where('chat_id', (string) $message->recipient)->first();

        if ($binding === null || ! $this->recipients->stillEligible($binding, $type)) {
            throw new TelegramAuthorizationException(
                'Recipient is no longer eligible to receive this notification (binding revoked, account or capability changed).',
            );
        }

        // Stale-binding guard: a chat linked through an OLDER bot identity must
        // never receive deliveries from a replacement bot — the queue may hold
        // rows enqueued before the replacement. Both ids known and different =
        // park the row; a null binding bot_id is a legacy link and stays allowed.
        $botId = TelegramConfig::resolve()['botId'];

        if ($botId !== null && $binding->bot_id !== null && (int) $binding->bot_id !== (int) $botId) {
            throw new TelegramAuthorizationException(
                'Binding was linked to a different bot identity; staff must relink through the current bot.',
            );
        }

        $text = $this->compose($message);

        if (trim($text) === '') {
            throw new TelegramApiException('The message has no copy to send.');
        }

        $result = $this->bot->sendMessage($binding->chat_id, $text);

        return isset($result['message_id']) ? (string) $result['message_id'] : null;
    }

    /** Title line + body, plain text (Telegram copy carries no markup by design). */
    private function compose(OutboxMessage $message): string
    {
        $title = trim((string) $message->subject);
        $body = trim((string) $message->body);

        return $title !== '' ? $title."\n\n".$body : $body;
    }
}
