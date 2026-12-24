<?php

namespace App\Http\Resources;

use App\Models\OutboxMessage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Wire shape for one outbox row (V9 §3) — mirrors OutboxMessage in
 * client/src/services/types.ts key for key, including which keys are optional: the
 * admin ledger renders `subject`, `relatedEntityId` and `resentCount` conditionally,
 * and an explicit null would make a queued SMS look different from a sent one.
 *
 * `id` is the row uuid, never the numeric primary key. The ledger is the screen where
 * an operator resends a message to a real customer, and an enumerable id there turns
 * every other customer's message trail into a guess.
 *
 * `error` and `attempts` are NOT in the mock's type — the demo could only ever report
 * a simulated success, so it had nothing to show. They are the reason the backend
 * ledger is trustworthy: a parked row states which transport error stopped it.
 *
 * @mixin OutboxMessage
 */
final class OutboxMessageResource extends JsonResource
{
    /** @return array<string, mixed> */
    public static function wire(OutboxMessage $message): array
    {
        $out = [
            'id' => (string) $message->uuid,
            'channel' => $message->channel->value,
            'recipient' => (string) $message->recipient,
            'templateKey' => $message->template_key->value,
            'locale' => in_array($message->locale, (array) config('lumex.locales', ['hy', 'ru']), true)
                ? (string) $message->locale
                : (string) config('lumex.default_locale', 'hy'),
            'body' => (string) $message->body,
            'status' => $message->status->value,
            'createdAt' => $message->created_at instanceof \DateTimeInterface
                ? $message->created_at->format(DATE_ATOM)
                : (string) $message->created_at,
            'error' => $message->error !== null && $message->error !== '' ? $message->error : null,
            'attempts' => (int) $message->attempts,
        ];

        if ($message->subject !== null && $message->subject !== '') {
            $out['subject'] = $message->subject;
        }

        if ($message->user_id !== null) {
            $out['userId'] = (string) $message->user_id;
        }

        // The staff-facing Telegram channel attaches its own entity kinds
        // (stock balances, daily summaries, …) alongside the customer ones.
        // Phase 04 §9 — the supplier-payable and accounting-posting kinds were
        // retired with their workflows; no live producer remains and the ledger
        // carries no historical rows of those types.
        if (in_array($message->related_entity_type, [
            'order', 'product', 'callback', 'user', 'chat_conversation',
            'payment_attempt', 'payment_intent', 'return_request', 'refund',
            'inventory_balance', 'daily_summary', 'app_failure', 'backup',
        ], true)) {
            $out['relatedEntityType'] = (string) $message->related_entity_type;
        }

        if ($message->related_entity_id !== null && $message->related_entity_id !== '') {
            $out['relatedEntityId'] = $message->related_entity_id;
        }

        if ((int) $message->resent_count > 0) {
            $out['resentCount'] = (int) $message->resent_count;
        }

        if ($message->sent_at instanceof \DateTimeInterface) {
            $out['sentAt'] = $message->sent_at->format(DATE_ATOM);
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var OutboxMessage $message */
        $message = $this->resource;

        return self::wire($message);
    }
}
