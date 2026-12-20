<?php

namespace App\Http\Resources;

use App\Enums\TelegramCategory;
use App\Models\TelegramBinding;

/**
 * Wire shape for one linked staff Telegram chat (the "connected staff
 * accounts" list, Telegram Business Notification Center §5).
 *
 * `chatId` is deliberately NOT serialized: the raw Telegram chat identifier is
 * an account-scoped secret (it is what a delivery is addressed to), so the
 * screen gets a masked hint instead. The categories map is returned with the
 * "absent key means on" default already resolved, so the toggle UI never has
 * to re-derive it.
 */
final class TelegramBindingResource
{
    /** @return array<string, mixed> */
    public static function wire(TelegramBinding $binding): array
    {
        $categories = TelegramCategory::allEnabled();

        foreach ((array) ($binding->categories ?? []) as $category => $enabled) {
            if (array_key_exists((string) $category, $categories)) {
                $categories[(string) $category] = (bool) $enabled;
            }
        }

        $chatId = (string) $binding->chat_id;

        return [
            'id' => (string) $binding->uuid,
            'userId' => $binding->user_id !== null ? (string) $binding->user_id : null,
            'userName' => $binding->user?->name,
            'userEmail' => $binding->user?->email,
            'userStatus' => $binding->user?->status->value,
            'chatIdHint' => mb_substr($chatId, -4),
            'username' => $binding->username,
            'firstName' => $binding->first_name,
            'locale' => (string) $binding->locale,
            'status' => (string) $binding->status,
            'categories' => $categories,
            'summaryEnabled' => (bool) $binding->summary_enabled,
            'linkedAt' => $binding->linked_at?->toIso8601String(),
            'lastInboundAt' => $binding->last_inbound_at?->toIso8601String(),
            'revokedAt' => $binding->revoked_at?->toIso8601String(),
        ];
    }
}
