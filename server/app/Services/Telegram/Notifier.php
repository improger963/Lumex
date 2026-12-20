<?php

namespace App\Services\Telegram;

use App\Enums\TelegramEventType;
use App\Services\Communication\Outbox;
use Illuminate\Support\Facades\Cache;

/**
 * The one entry point domain events and schedulers call (Telegram Business
 * Notification Center §2/§6).
 *
 * `notify()` does four things and nothing else:
 *
 *  1. GUARD — with no env credentials (or the runtime kill switch off) there
 *     are no rows and no claims of delivery (§8); Telegram failures here never
 *     bubble into the caller's business flow (§6: orders, payments and the
 *     like must never be blocked by a notification).
 *  2. THROTTLE — operational alerts (stock sweeps, chat flurries, retry
 *     loops) are deduplicated on event+entity for `alert_throttle_minutes`
 *     before anything is enqueued, so a storm collapses into one message.
 *     Customer-driven events are never throttled — they deduplicate on the
 *     idempotency key instead, which the outbox enforces.
 *  3. BUILD the admin deep link — the SPA route of the event, with its
 *     `{token}` placeholders filled from the event's own variables, prefixed
 *     by the frontend origin. The link carries NO token or credential: opening
 *     it requires a normal authenticated, capability-checked admin session.
 *  4. DELEGATE — to {@see Outbox::enqueueStaff()}, which renders, applies the
 *     stable event+recipient idempotency key and queues the durable rows.
 *
 * The caller supplies authoritative business values only; this class never
 * invents figures (§2).
 */
final class Notifier
{
    public function __construct(
        private readonly Outbox $outbox,
        private readonly SettingsService $settings,
    ) {}

    /**
     * @param  array<string, mixed>  $vars  the event's template tokens
     * @param  array{entityType?: string|null, entityId?: string|null, idempotencySuffix?: string|null}  $context
     * @return int number of outbox rows created (0 = guarded, throttled or nobody eligible)
     */
    public function notify(TelegramEventType $type, array $vars, array $context = []): int
    {
        if (! $this->settings->isLive()) {
            return 0;
        }

        // Storm guard for operational alerts (§6): one message per event+entity
        // per throttle window. Customer-driven events skip this entirely. Chat
        // flurries get their own (shorter) window — a busy thread is news,
        // a hundred-message thread is one alert.
        if ($type->throttled()) {
            $entity = (string) ($context['entityId'] ?? '');
            $throttleKey = 'lumex:telegram:throttle:'.$type->value.':'.$entity;
            $windowKey = $type === TelegramEventType::ChatMessage ? 'chat_throttle_minutes' : 'alert_throttle_minutes';
            $minutes = max(1, (int) config("lumex.communication.telegram.{$windowKey}", 30));

            if (Cache::has($throttleKey)) {
                return 0;
            }

            Cache::put($throttleKey, 1, now()->addMinutes($minutes));
        }

        $vars = $this->withAdminUrl($type, $vars);

        // Stable event key: same entity + same event within its natural window
        // collides on the unique idempotency column and is skipped (§6).
        $entityId = (string) ($context['entityId'] ?? '');
        $suffix = (string) ($context['idempotencySuffix'] ?? '');
        $idempotencyBase = 'tg:'.$type->value.':'.($entityId !== '' ? $entityId : 'adhoc').($suffix !== '' ? ':'.$suffix : '');

        return count($this->outbox->enqueueStaff($type, $vars, [
            'relatedEntityType' => $context['entityType'] ?? null,
            'relatedEntityId' => $entityId !== '' ? $entityId : null,
            'idempotencyBase' => $idempotencyBase,
        ]));
    }

    /**
     * Append the admin deep link to the variable map. Placeholders like
     * `{orderNumber}` are filled from the event's own variables; anything the
     * caller did not supply blanks, so a link can never carry a half-built
     * identifier.
     *
     * @param  array<string, mixed>  $vars
     * @return array<string, mixed>
     */
    private function withAdminUrl(TelegramEventType $type, array $vars): array
    {
        $route = $type->adminRoute();

        $vars['adminUrl'] = (string) preg_replace_callback(
            '/\{(\w+)\}/',
            static fn (array $m): string => preg_match('/^\w+$/', (string) ($vars[$m[1]] ?? '')) === 1
                ? (string) $vars[$m[1]]
                : '',
            $route,
        );

        $origin = rtrim((string) config('lumex.frontend_url', ''), '/');

        if ($origin !== '') {
            $vars['adminUrl'] = $origin.$vars['adminUrl'];
        }

        return $vars;
    }
}
