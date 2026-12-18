<?php

namespace App\Services\Communication;

use App\Enums\AuditEvent;
use App\Enums\NotificationTemplateKey;
use App\Exceptions\ApiException;
use App\Http\Middleware\AssignRequestId;
use App\Models\AuditLog;
use App\Models\NotificationTemplate;
use App\Models\User;
use Illuminate\Support\Carbon;
use JsonException;

/**
 * Authoritative notification copy (V9 §3).
 *
 * Mirrors the client's two-tier read in `getTemplateOrDefault()` /
 * `adminGetNotificationTemplates()`: the exported defaults are the floor, a stored
 * row overrides them, and nothing in between is invented. Resolution therefore
 * never returns null — an install that has not run the seeder still sends the copy
 * the storefront was QA'd against, and one that has sends what its editor wrote.
 *
 * A fallback template is an UNSAVED model. That matters: rows are the audit trail of
 * what an editor decided, and silently persisting a default on first read would turn
 * every unseeded test fixture into an "admin edited this template" record.
 */
final class Templates
{
    /** @var array<string, array{emailSubject: array{hy: string, ru: string}, emailBody: array{hy: string, ru: string}, smsBody: array{hy: string, ru: string}}>|null */
    private ?array $exported = null;

    /**
     * Every template the admin editor can open, in enum order, defaults overlaid by
     * stored rows — the exact `adminGetNotificationTemplates()` contract.
     *
     * @return list<NotificationTemplate>
     */
    public function all(): array
    {
        $stored = [];

        foreach (NotificationTemplate::query()->get() as $row) {
            $stored[$row->key instanceof NotificationTemplateKey ? $row->key->value : (string) $row->key] = $row;
        }

        $out = [];

        foreach (NotificationTemplateKey::cases() as $case) {
            $out[] = $stored[$case->value] ?? $this->fallback($case);
        }

        return $out;
    }

    /** The row an editor saved, if there is one. Used for version-conflict checks. */
    public function row(NotificationTemplateKey $key): ?NotificationTemplate
    {
        return NotificationTemplate::query()->where('key', $key->value)->first();
    }

    public function resolve(NotificationTemplateKey $key): NotificationTemplate
    {
        return $this->row($key) ?? $this->fallback($key);
    }

    /**
     * Is there anything to send on this channel? `Outbox` records a failure instead of
     * queueing a blank email, so a missing translation is visible in the outbox
     * rather than delivered as an empty message (§3).
     */
    public function hasCopy(NotificationTemplate $template, string $channel): bool
    {
        if ($channel === 'sms') {
            return $this->anyText($template->sms_body);
        }

        // An email with no body is not an email; a blank subject is merely ugly, and
        // the client's renderer tolerates it.
        return $this->anyText($template->email_body);
    }

    /** @param  array<string, string|null>|null  $map */
    private function anyText(?array $map): bool
    {
        foreach ((array) $map as $value) {
            if (trim((string) $value) !== '') {
                return true;
            }
        }

        return false;
    }

    private function fallback(NotificationTemplateKey $key): NotificationTemplate
    {
        $entry = $this->exported()[$key->value] ?? null;

        return new NotificationTemplate([
            'key' => $key->value,
            'event_group' => $key->eventGroup()->value,
            'email_subject' => $entry['emailSubject'] ?? ['hy' => '', 'ru' => ''],
            'email_body' => $entry['emailBody'] ?? ['hy' => '', 'ru' => ''],
            'sms_body' => $entry['smsBody'] ?? ['hy' => '', 'ru' => ''],
            'variables' => $key->variables(),
            'version' => 1,
            'updated_by' => null,
        ]);
    }

    /**
     * An admin saved copy.
     *
     * The row is created on first save and versioned from then on, because editing
     * notification copy changes what every future customer receives and two editors in
     * the same screen must not overwrite each other silently. The stored `variables`
     * allow-list is re-derived from the enum rather than taken from the payload: which
     * tokens a key supports is code, not content, and accepting it from the client would
     * let a request widen what the renderer substitutes.
     *
     * @param  array{emailSubject?: array{hy?: string|null, ru?: string|null}|null, emailBody?: array{hy?: string|null, ru?: string|null}|null, smsBody?: array{hy?: string|null, ru?: string|null}|null, expectedVersion?: int|null}  $payload
     */
    public function save(NotificationTemplateKey $key, array $payload, User $actor): NotificationTemplate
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
            'emailSubject' => $existing->email_subject,
            'emailBody' => $existing->email_body,
            'smsBody' => $existing->sms_body,
        ] : null;

        $attributes = [
            'event_group' => $key->eventGroup()->value,
            'email_subject' => self::pair($payload['emailSubject'] ?? null),
            'email_body' => self::pair($payload['emailBody'] ?? null),
            'sms_body' => self::pair($payload['smsBody'] ?? null),
            'variables' => $key->variables(),
            'version' => $current + 1,
            'updated_by' => $actor->name,
            'updated_by_id' => $actor->id,
        ];

        $template = NotificationTemplate::query()->updateOrCreate(
            ['key' => $key->value],
            $attributes,
        );

        $this->audit(AuditEvent::NotificationTemplateUpdated, $key, $actor, [
            'before' => $before,
            'after' => [
                'emailSubject' => $template->email_subject,
                'emailBody' => $template->email_body,
                'smsBody' => $template->sms_body,
            ],
            'version' => $template->version,
        ]);

        return $template;
    }

    /**
     * Copy edits are audited with their before/after, because the question "why did the
     * customer get that wording" is answered here and not in the message row.
     *
     * @param  array<string, mixed>  $metadata
     */
    private function audit(AuditEvent $event, NotificationTemplateKey $key, User $actor, array $metadata): void
    {
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $actor->id,
            'actor_email' => $actor->email,
            'target_user_id' => null,
            'target_type' => 'notificationTemplate',
            'target_id' => $key->value,
            'event' => $event->value,
            'request_id' => self::string(request()->attributes->get(AssignRequestId::ATTRIBUTE)),
            'ip_address' => self::string(request()->ip()),
            'user_agent' => ($ua = request()->userAgent()) !== null ? mb_substr($ua, 0, 512) : null,
            'metadata' => $metadata,
        ]);
    }

    /**
     * Both locales are always written, and an empty side stays empty: the mock's
     * `adminUpdateNotificationTemplate` stores what the editor typed, and
     * TemplateRenderer decides at send time whether to fall back hy → ru. Silently
     * restoring the exported default here would mean an admin who deleted a translation
     * could not tell whether it was gone, and the outbox would send copy nobody approved.
     *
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

    private static function string(mixed $value): ?string
    {
        return is_string($value) && $value !== '' ? $value : null;
    }

    /**
     * @return array<string, array{emailSubject: array{hy: string, ru: string}, emailBody: array{hy: string, ru: string}, smsBody: array{hy: string, ru: string}}>
     */
    private function exported(): array
    {
        if ($this->exported !== null) {
            return $this->exported;
        }

        $source = database_path('seeders/data/notification_templates.json');

        if (! is_file($source)) {
            return $this->exported = [];
        }

        try {
            $payload = json_decode((string) file_get_contents($source), true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            // A corrupt export must not take the storefront down mid-checkout. The
            // seeder is the place that refuses to plant it; here it degrades to
            // "no copy", which Outbox records as a delivery failure.
            return $this->exported = [];
        }

        /** @var array<string, array<string, array<string, string>>> $templates */
        $templates = (array) ($payload['templates'] ?? []);

        return $this->exported = $templates;
    }
}
