<?php

namespace App\Support;

use App\Enums\NotificationTemplateKey;
use App\Enums\TelegramEventType;
use Illuminate\Contracts\Database\Eloquent\CastsAttributes;
use ValueError;

/**
 * `outbox_messages.template_key` cast (Telegram Business Notification Center).
 *
 * The column carries two closed vocabularies: customer template keys
 * ({@see NotificationTemplateKey}) and staff Telegram event types
 * ({@see TelegramEventType}). A plain enum cast would fatal on the other
 * vocabulary's rows, so this cast resolves either and keeps both as string-backed
 * enums — every `->value` read in the ledger, the resources and the renderer
 * works unchanged on both.
 *
 * An unknown value throws: template keys are code, not data, and a row that
 * carries neither vocabulary is corruption that must surface, not degrade.
 */
final class TemplateKeyCast implements CastsAttributes
{
    /** @return NotificationTemplateKey|TelegramEventType */
    public function get(mixed $model, string $key, mixed $value, array $attributes): mixed
    {
        if (! is_string($value) || $value === '') {
            throw new ValueError('Outbox template_key must be a non-empty string.');
        }

        return NotificationTemplateKey::tryFrom($value)
            ?? TelegramEventType::tryFrom($value)
            ?? throw new ValueError("Unknown outbox template_key: {$value}");
    }

    public function set(mixed $model, string $key, mixed $value, array $attributes): mixed
    {
        return $value instanceof \BackedEnum ? $value->value : $value;
    }
}
