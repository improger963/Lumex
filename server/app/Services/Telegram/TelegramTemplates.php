<?php

namespace App\Services\Telegram;

use App\Enums\AuditEvent;
use App\Enums\TelegramEventType;
use App\Exceptions\ApiException;
use App\Models\TelegramTemplate;
use App\Models\User;
use App\Services\Communication\Outbox;
use App\Services\Communication\TemplateRenderer;
use App\Services\Communication\Templates;
use JsonException;

/**
 * Staff-facing Telegram copy: the staff-side twin of
 * {@see Templates} (Telegram Business
 * Notification Center §3).
 *
 * Same two-tier contract, nothing invented in between: the exported JSON
 * fixture (`database/seeders/data/telegram_templates.json`) is the floor, a
 * stored `telegram_templates` row overrides it, and a fallback is an UNSAVED
 * model — persisting defaults on first read would turn every unseeded install
 * into an "admin edited this template" record.
 *
 * Substitution reuses {@see TemplateRenderer::renderText()} — the same
 * `{{token}}` rule as customer mail, so an unknown token blanks instead of
 * leaking a literal — and the same hy → ru locale fallback. Amount tokens are
 * expected pre-formatted by the caller (each event service formats with
 * `TemplateRenderer::formatAmd()`), because staff messages mix AMD totals with
 * counts and dates that are not amounts.
 */
final class TelegramTemplates
{
    /** @var array<string, array{title: array{hy: string, ru: string}, body: array{hy: string, ru: string}}>|null */
    private ?array $exported = null;

    /** @var array<string, array{hy: string, ru: string}>|null */
    private ?array $commands = null;

    /** @var array<string, mixed>|null */
    private ?array $fixture = null;

    private bool $fixtureRead = false;

    public function __construct(private readonly TemplateRenderer $renderer) {}

    /** Every template an editor can open, in enum order, defaults overlaid by stored rows. */
    public function all(): array
    {
        $stored = [];

        foreach (TelegramTemplate::query()->get() as $row) {
            $stored[$row->key] = $row;
        }

        $out = [];

        foreach (TelegramEventType::cases() as $case) {
            $out[] = $stored[$case->value] ?? $this->fallback($case);
        }

        return $out;
    }

    public function row(TelegramEventType $key): ?TelegramTemplate
    {
        return TelegramTemplate::query()->where('key', $key->value)->first();
    }

    public function resolve(TelegramEventType $key): TelegramTemplate
    {
        return $this->row($key) ?? $this->fallback($key);
    }

    /**
     * Render one message: title line + body, in the recipient's locale with the
     * hy → ru fallback. Returns empty strings when the template has no copy —
     * {@see Outbox} parks those as visible failures
     * instead of delivering a blank message.
     *
     * @param  array<string, mixed>  $vars
     * @return array{title: string, body: string}
     */
    public function render(TelegramEventType $key, string $locale, array $vars): array
    {
        $template = $this->resolve($key);

        return [
            'title' => $this->renderer->renderText($this->pick($template->title, $locale), $locale, $vars),
            'body' => $this->renderer->renderText($this->pick($template->body, $locale), $locale, $vars),
        ];
    }

    /**
     * An admin saved copy. Versioned like the customer templates: editing staff
     * copy changes what every future alert says, and two editors in the same
     * screen must not overwrite each other silently. The stored `variables`
     * allow-list is re-derived from the enum — which tokens a key supports is
     * code, not content.
     *
     * @param  array{title?: array{hy?: string|null, ru?: string|null}|null, body?: array{hy?: string|null, ru?: string|null}|null, expectedVersion?: int|null}  $payload
     */
    public function save(TelegramEventType $key, array $payload, User $actor): TelegramTemplate
    {
        $existing = $this->row($key);
        $current = (int) ($existing?->version ?? 1);
        $expected = $payload['expectedVersion'] ?? null;

        if ($expected !== null && (int) $expected !== $current) {
            throw new ApiException(
                statusCode: 409,
                errorCode: 'VERSION_CONFLICT',
                message: 'This record has been modified in another session',
                details: ['expectedVersion' => (int) $expected, 'currentVersion' => $current],
            );
        }

        $before = $existing !== null ? [
            'title' => $existing->title,
            'body' => $existing->body,
        ] : null;

        $template = TelegramTemplate::query()->updateOrCreate(
            ['key' => $key->value],
            [
                'category' => $key->category()->value,
                'title' => self::pair($payload['title'] ?? null),
                'body' => self::pair($payload['body'] ?? null),
                'variables' => $key->variables(),
                'version' => $current + 1,
                'updated_by' => $actor->name,
                'updated_by_id' => $actor->id,
            ],
        );

        AuditLogWrite::write(AuditEvent::TelegramTemplateUpdated, $actor, 'telegramTemplate', $key->value, [
            'before' => $before,
            'after' => ['title' => $template->title, 'body' => $template->body],
            'version' => $template->version,
        ], $actor->id);

        return $template;
    }

    /**
     * Operational bot reply copy (/start, /connect, /status, /disconnect, /help
     * and their outcomes) — read from the same committed fixture, never retyped
     * in PHP. These are replies to VERIFIED webhook commands, not event
     * notifications, so they live beside the templates in one JSON export.
     */
    public function command(string $key, string $locale): string
    {
        if ($this->commands === null) {
            $raw = (array) ($this->fixture()['commands'] ?? []);
            $out = [];

            foreach ($raw as $name => $pair) {
                $pair = (array) $pair;
                $out[(string) $name] = [
                    'hy' => (string) ($pair['hy'] ?? ''),
                    'ru' => (string) ($pair['ru'] ?? ''),
                ];
            }

            $this->commands = $out;
        }

        return $this->pick($this->commands[$key] ?? null, $locale);
    }

    /**
     * Localized column reader — the TemplateRenderer::pick() rule: requested
     * locale, then Armenian, then any non-empty value, so a half-translated
     * template sends real copy instead of a blank message.
     *
     * @param  array<string, string|null>|null  $map
     */
    private function pick(?array $map, string $locale): string
    {
        $map = (array) $map;

        foreach ([$locale, 'hy'] as $candidate) {
            $value = trim((string) ($map[$candidate] ?? ''));
            if ($value !== '') {
                return $value;
            }
        }

        foreach ($map as $value) {
            $value = trim((string) $value);
            if ($value !== '') {
                return $value;
            }
        }

        return '';
    }

    private function fallback(TelegramEventType $key): TelegramTemplate
    {
        $entry = $this->exported()[$key->value] ?? null;

        return new TelegramTemplate([
            'key' => $key->value,
            'category' => $key->category()->value,
            'title' => $entry['title'] ?? ['hy' => '', 'ru' => ''],
            'body' => $entry['body'] ?? ['hy' => '', 'ru' => ''],
            'variables' => $key->variables(),
            'version' => 1,
            'updated_by' => null,
        ]);
    }

    /**
     * @param  array{hy?: string|null, ru?: string|null}|null  $value
     * @return array{hy: string, ru: string}
     */
    private static function pair(?array $value): array
    {
        $out = [];

        foreach (['hy', 'ru'] as $locale) {
            $out[$locale] = trim((string) ($value[$locale] ?? ''));
        }

        return $out;
    }

    /**
     * @return array<string, array{title: array{hy: string, ru: string}, body: array{hy: string, ru: string}}>
     */
    private function exported(): array
    {
        if ($this->exported !== null) {
            return $this->exported;
        }

        /** @var array<string, array<string, array<string, string>>> $templates */
        $templates = (array) ($this->fixture()['templates'] ?? []);

        return $this->exported = $templates;
    }

    /**
     * The committed fixture, decoded once per instance. A corrupt or absent
     * export degrades to "no copy" — the seeder is the place that refuses to
     * plant it; here delivery simply records a visible failure instead.
     *
     * @return array<string, mixed>
     */
    private function fixture(): array
    {
        if ($this->fixtureRead) {
            return $this->fixture ?? [];
        }

        $this->fixtureRead = true;
        $source = database_path('seeders/data/telegram_templates.json');

        if (! is_file($source)) {
            return $this->fixture = [];
        }

        try {
            $payload = json_decode((string) file_get_contents($source), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return $this->fixture = [];
        }

        return $this->fixture = is_array($payload) ? $payload : [];
    }
}
