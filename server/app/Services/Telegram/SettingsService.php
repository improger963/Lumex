<?php

namespace App\Services\Telegram;

use App\Enums\AuditEvent;
use App\Enums\TelegramCategory;
use App\Models\TelegramSettings;
use App\Models\User;

/**
 * Runtime state of the Telegram integration (Telegram Business Notification
 * Center §5/§8 + Dynamic Admin Configuration): the single `telegram_settings`
 * row, lazily created.
 *
 * Two switches exist on purpose and must not be conflated:
 *
 *  - the CREDENTIAL resolver ({@see TelegramConfig}) decides whether the
 *    integration has a bot at all — admin-managed encrypted credentials first,
 *    legacy env second, explicitly disconnected installs locked out. Without
 *    credentials no rows are ever created and the webhook refuses everything;
 *  - the runtime kill switch (this row's `enabled`) lets an operator silence
 *    deliveries from the admin interface without touching credentials.
 *
 * Credentials stored here are ENCRYPTED at rest and this service never reads,
 * writes or exposes their values — {@see TelegramConfig} is the only resolver.
 */
final class SettingsService
{
    public function current(): TelegramSettings
    {
        return TelegramSettings::query()->firstOrCreate(
            [],
            [
                'enabled' => true,
                'categories' => null,
                'summary_enabled' => true,
                'summary_time' => null,
            ],
        );
    }

    /** Credentials present (any source) AND the runtime kill switch on. */
    public function isLive(): bool
    {
        return TelegramConfig::isLive();
    }

    /** Whether the resolved credentials allow any delivery at all (§8). */
    public static function credentialsPresent(): bool
    {
        return TelegramConfig::credentialsPresent();
    }

    /**
     * Operator-facing update of the runtime state. Audited with before/after
     * because "why did nobody get the alert" is answered here and not in the
     * outbox rows that were never created.
     *
     * @param  array{enabled?: bool|null, categories?: array<string, bool>|null, summary_enabled?: bool|null, summary_time?: string|null}  $payload
     */
    public function update(array $payload, User $actor): TelegramSettings
    {
        $settings = $this->current();
        $before = [
            'enabled' => (bool) $settings->enabled,
            'categories' => $settings->categories,
            'summary_enabled' => (bool) $settings->summary_enabled,
            'summary_time' => $settings->summary_time,
        ];

        if (array_key_exists('enabled', $payload) && $payload['enabled'] !== null) {
            $settings->enabled = (bool) $payload['enabled'];
        }

        if (array_key_exists('summary_enabled', $payload) && $payload['summary_enabled'] !== null) {
            $settings->summary_enabled = (bool) $payload['summary_enabled'];
        }

        if (array_key_exists('summary_time', $payload)) {
            $time = trim((string) ($payload['summary_time'] ?? ''));
            $settings->summary_time = preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time) === 1 ? $time : null;
        }

        if (isset($payload['categories']) && is_array($payload['categories'])) {
            $settings->categories = self::categoryMap($payload['categories']);
        }

        $settings->updated_by = $actor->name;
        $settings->updated_by_id = $actor->id;
        $settings->save();

        // The kill switch decides isLive() — invalidate immediately so queue
        // workers and every other process see the change without a restart.
        TelegramConfig::flush();

        // telegram_settings has no uuid column — the row id is its audit target.
        AuditLogWrite::telegram(AuditEvent::TelegramSettingsUpdated, (string) $settings->id, $actor, [
            'before' => $before,
            'after' => [
                'enabled' => (bool) $settings->enabled,
                'categories' => $settings->categories,
                'summary_enabled' => (bool) $settings->summary_enabled,
                'summary_time' => $settings->summary_time,
            ],
        ]);

        return $settings;
    }

    /**
     * Coerce an incoming category map to boolean-only values keyed by known
     * categories — an unknown key is dropped rather than stored, so the wire
     * shape always matches {@see TelegramCategory}.
     *
     * @param  array<string, mixed>  $map
     * @return array<string, bool>
     */
    public static function categoryMap(array $map): array
    {
        $out = [];

        foreach (TelegramCategory::cases() as $category) {
            if (array_key_exists($category->value, $map)) {
                $out[$category->value] = (bool) $map[$category->value];
            }
        }

        return $out;
    }
}
