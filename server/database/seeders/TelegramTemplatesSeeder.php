<?php

namespace Database\Seeders;

use App\Enums\TelegramEventType;
use App\Models\TelegramTemplate;
use App\Services\Telegram\TelegramTemplates;
use Illuminate\Database\Seeder;
use JsonException;

/**
 * Default staff-facing Telegram copy (Telegram Business Notification Center §3).
 *
 * Same discipline as {@see NotificationTemplatesSeeder}: the wording lives in
 * the committed `data/telegram_templates.json` — hand-copying fourteen
 * bilingual templates into PHP would create a second source of truth, and
 * Armenian text is exactly the kind of content that silently corrupts when it
 * is retyped.
 *
 * Only `title`, `body`, `category` and `variables` are planted here; the
 * tokens a template may use come from {@see TelegramEventType::variables()},
 * so content and the allow-list can never drift apart.
 *
 * Insert-if-missing only: re-seeding must not roll back copy an editor has
 * already corrected in the admin (the stored row overrides the fixture floor
 * at render time anyway — see {@see TelegramTemplates}).
 */
final class TelegramTemplatesSeeder extends Seeder
{
    public function run(): void
    {
        $source = database_path('seeders/data/telegram_templates.json');

        if (! is_file($source)) {
            $this->command?->warn('telegram_templates.json missing — restore it from the repository');

            return;
        }

        try {
            $payload = json_decode((string) file_get_contents($source), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException $e) {
            throw new \RuntimeException('telegram_templates.json is not valid JSON: '.$e->getMessage(), previous: $e);
        }

        $created = 0;
        $skipped = 0;

        foreach ((array) ($payload['templates'] ?? []) as $key => $entry) {
            $type = TelegramEventType::tryFrom((string) $key);

            // An unknown key is a stale or hand-edited export, not something to
            // guess at: it would seed a row no code path can ever render.
            if ($type === null) {
                throw new \RuntimeException("Exported Telegram template '{$key}' is not a known TelegramEventType");
            }

            if (TelegramTemplate::query()->where('key', $type->value)->exists()) {
                $skipped++;

                continue;
            }

            TelegramTemplate::query()->create([
                'key' => $type->value,
                'category' => $type->category()->value,
                'title' => self::pair($entry['title'] ?? null, $type->value, 'title'),
                'body' => self::pair($entry['body'] ?? null, $type->value, 'body'),
                'variables' => $type->variables(),
                'version' => 1,
                'updated_by' => 'system',
            ]);

            $created++;
        }

        // A seeded set with a hole in it sends blank copy for that event, which
        // is how an alert quietly disappears. Say so loudly instead.
        $seeded = array_map(
            static fn (mixed $key): string => $key instanceof TelegramEventType ? $key->value : (string) $key,
            TelegramTemplate::query()->pluck('key')->all(),
        );

        $missing = array_values(array_diff(TelegramEventType::values(), $seeded));

        $this->command?->info(
            "Telegram templates: {$created} created, {$skipped} already present"
            .($missing !== [] ? ' — MISSING: '.implode(', ', $missing) : '.'),
        );
    }

    /**
     * Both locales are required. A half-translated export aborts the seed
     * rather than planting copy that sends in one language only.
     *
     * @return array{hy: string, ru: string}
     */
    private static function pair(mixed $value, string $key, string $field): array
    {
        $row = (array) $value;
        $hy = trim((string) ($row['hy'] ?? ''));
        $ru = trim((string) ($row['ru'] ?? ''));

        if ($hy === '' || $ru === '') {
            throw new \RuntimeException("Exported Telegram template '{$key}.{$field}' is missing an hy or ru string");
        }

        return ['hy' => $hy, 'ru' => $ru];
    }
}
