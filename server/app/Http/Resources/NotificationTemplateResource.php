<?php

namespace App\Http\Resources;

use App\Enums\NotificationEventGroup;
use App\Enums\NotificationTemplateKey;
use App\Models\NotificationTemplate;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Editable notification copy (V9 §3) — mirrors NotificationTemplate in
 * client/src/services/types.ts.
 *
 * The three copy fields are always emitted as complete {hy, ru} objects, even when one
 * side is empty, because the editor binds two textareas per field: omitting a locale
 * would leave that input holding the previous template's text while the user typed.
 *
 * `version` is the optimistic-lock token the editor posts back as `expectedVersion`,
 * and `variables` is the token allow-list, so the form can offer {{customerName}}
 * instead of making an admin remember it.
 *
 * @mixin NotificationTemplate
 */
final class NotificationTemplateResource extends JsonResource
{
    /** @return array<string, mixed> */
    public static function wire(NotificationTemplate $template): array
    {
        $out = [
            'key' => $template->key instanceof NotificationTemplateKey
                ? $template->key->value
                : (string) $template->key,
            'eventGroup' => $template->event_group instanceof NotificationEventGroup
                ? $template->event_group->value
                : (string) $template->event_group,
            'emailSubject' => (object) self::pair($template->email_subject),
            'emailBody' => (object) self::pair($template->email_body),
            'smsBody' => (object) self::pair($template->sms_body),
            'variables' => array_values((array) $template->variables),
            'updatedAt' => $template->updated_at instanceof \DateTimeInterface
                ? $template->updated_at->format(DATE_ATOM)
                : (string) now()->format(DATE_ATOM),
            'version' => (int) ($template->version ?? 1),
        ];

        if (is_string($template->updated_by) && $template->updated_by !== '') {
            $out['updatedBy'] = $template->updated_by;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var NotificationTemplate $template */
        $template = $this->resource;

        return self::wire($template);
    }

    /**
     * Both locales always present — an absent key reads as "not translated yet" in the
     * editor, which is a different statement from "this side is empty".
     *
     * @param  array<string, string|null>|null  $value
     * @return array{hy: string, ru: string}
     */
    private static function pair(?array $value): array
    {
        return [
            'hy' => trim((string) ($value['hy'] ?? '')),
            'ru' => trim((string) ($value['ru'] ?? '')),
        ];
    }
}
