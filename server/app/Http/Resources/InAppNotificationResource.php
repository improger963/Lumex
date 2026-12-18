<?php

namespace App\Http\Resources;

use App\Models\InAppNotification;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Wire shape for one bell entry (V9 §3) — mirrors InAppNotification in
 * client/src/services/types.ts, including which keys are OPTIONAL: the client
 * distinguishes "no user id" from "empty user id" when it matches ownership, so an
 * empty string here would silently widen who can claim the notification.
 *
 * `title` / `body` stay as {hy, ru} objects rather than being resolved to the
 * reader's locale. The bell keeps entries from before a language switch, and the
 * client already renders LocalizedString; flattening server-side would throw away
 * the translation the admin just authored.
 *
 * @mixin InAppNotification
 */
final class InAppNotificationResource extends JsonResource
{
    /** @return array<string, mixed> */
    public static function wire(InAppNotification $n): array
    {
        $out = [
            'id' => $n->uuid,
            'type' => $n->type->value,
            'title' => (object) self::localePair($n->title),
            'body' => (object) self::localePair($n->body),
            'linkUrl' => (string) $n->link_url,
            'read' => (bool) $n->read,
            'createdAt' => $n->created_at instanceof \DateTimeInterface
                ? $n->created_at->format(DATE_ATOM)
                : (string) $n->created_at,
        ];

        if ($n->user_id !== null) {
            $out['userId'] = (string) $n->user_id;
        }

        if ($n->recipient_email !== null && $n->recipient_email !== '') {
            $out['recipientEmail'] = $n->recipient_email;
        }

        if ($n->visitor_id !== null && $n->visitor_id !== '') {
            $out['visitorId'] = $n->visitor_id;
        }

        if ($n->related_entity_id !== null && $n->related_entity_id !== '') {
            $out['relatedEntityId'] = $n->related_entity_id;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var InAppNotification $notification */
        $notification = $this->resource;

        return self::wire($notification);
    }

    /**
     * @param  array<string, mixed>|null  $value
     * @return array<string, string>
     */
    private static function localePair(?array $value): array
    {
        $out = [];

        foreach ((array) $value as $locale => $text) {
            if (is_string($text) && $text !== '') {
                $out[(string) $locale] = $text;
            }
        }

        return $out;
    }
}
