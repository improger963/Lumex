<?php

namespace Database\Seeders;

use App\Enums\NotificationTemplateKey;
use App\Models\NotificationTemplate;
use Illuminate\Database\Seeder;
use JsonException;

/**
 * Default notification copy (V9 §3).
 *
 * The wording is EXPORTED, not transcribed: `client/scripts/export-notification-templates.mts`
 * runs `buildDefaultNotificationTemplates()` — the copy the storefront was QA'd
 * against — and writes `data/notification_templates.json`. Hand-copying thirteen
 * bilingual templates into PHP would create a second source of truth that drifts on
 * the first edit, and Armenian text is exactly the kind of content that silently
 * corrupts when it is retyped.
 *
 * Two columns are deliberately NOT in the file: `event_group` and `variables`.
 * {@see NotificationTemplateKey} owns both mappings, so a template can never be
 * filed under a preference group in one layer and a different one in the other.
 *
 * Insert-if-missing only: re-seeding must not roll back copy an editor has already
 * corrected in the admin, and every row carries a `version` that the editor
 * optimistically locks on.
 */
final class NotificationTemplatesSeeder extends Seeder
{
    public function run(): void
    {
        $source = database_path('seeders/data/notification_templates.json');

        if (! is_file($source)) {
            $this->command?->warn('notification_templates.json missing — run client/scripts/export-notification-templates.mts');

            return;
        }

        try {
            $payload = json_decode((string) file_get_contents($source), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException $e) {
            throw new \RuntimeException('notification_templates.json is not valid JSON: '.$e->getMessage(), previous: $e);
        }

        $created = 0;
        $skipped = 0;

        foreach ((array) ($payload['templates'] ?? []) as $key => $entry) {
            $template = NotificationTemplateKey::tryFrom((string) $key);

            // An unknown key is a stale or hand-edited export, not something to
            // guess at: it would seed a row no code path can ever render.
            if ($template === null) {
                throw new \RuntimeException("Exported template '{$key}' is not a known NotificationTemplateKey");
            }

            if (NotificationTemplate::query()->where('key', $template->value)->exists()) {
                $skipped++;

                continue;
            }

            NotificationTemplate::query()->create([
                'key' => $template->value,
                'event_group' => $template->eventGroup()->value,
                'email_subject' => self::pair($entry['emailSubject'] ?? null, $template->value, 'emailSubject'),
                'email_body' => self::pair($entry['emailBody'] ?? null, $template->value, 'emailBody'),
                'sms_body' => self::pair($entry['smsBody'] ?? null, $template->value, 'smsBody'),
                'variables' => $template->variables(),
                'version' => 1,
                'updated_by' => 'system',
            ]);

            $created++;
        }

        // A seeded set with a hole in it sends nothing for that event, which is how
        // an order confirmation quietly disappears. Say so loudly instead.
        //
        // `key` is cast to the enum on the model, so the plucked column is a list of
        // cases and not the strings the export uses — comparing them directly would
        // blow up on the first seed instead of reporting the hole.
        $seeded = array_map(
            static fn (mixed $key): string => $key instanceof NotificationTemplateKey ? $key->value : (string) $key,
            NotificationTemplate::query()->pluck('key')->all(),
        );

        $missing = array_values(array_diff(NotificationTemplateKey::values(), $seeded));

        $this->command?->info(
            "Notification templates: {$created} created, {$skipped} already present"
            .($missing !== [] ? ' — MISSING: '.implode(', ', $missing) : '.'),
        );
    }

    /**
     * Both locales are required. An empty subject line is deliverable and useless,
     * so a half-translated export aborts the seed rather than planting it.
     *
     * @return array{hy: string, ru: string}
     */
    private static function pair(mixed $value, string $key, string $field): array
    {
        $row = (array) $value;
        $hy = trim((string) ($row['hy'] ?? ''));
        $ru = trim((string) ($row['ru'] ?? ''));

        if ($hy === '' || $ru === '') {
            throw new \RuntimeException("Exported template '{$key}.{$field}' is missing an hy or ru string");
        }

        return ['hy' => $hy, 'ru' => $ru];
    }
}
