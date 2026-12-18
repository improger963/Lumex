<?php

namespace App\Services\Communication;

use App\Enums\AuditEvent;
use App\Enums\NotificationChannel;
use App\Enums\NotificationTemplateKey;
use App\Enums\OutboxStatus;
use App\Http\Middleware\AssignRequestId;
use App\Jobs\DeliverOutboxMessage;
use App\Mail\OutboxMail;
use App\Models\AuditLog;
use App\Models\OutboxMessage;
use App\Models\User;
use App\Support\Phone;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Mail\SentMessage;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The outbox: one durable row per outbound message, and the only thing that may call
 * itself delivered (V9 §3).
 *
 * Three rules hold this together, and all three exist because the admin screen reads
 * this table and a compliance reviewer trusts it:
 *
 *  1. `sent` is written from the transport's own acceptance. Nothing that has not left
 *     the building is recorded as having left it — no timers, no defaults, no
 *     optimistic marks. An unreachable recipient or a disabled channel produces a
 *     visible row with a reason, never a silent success.
 *  2. A hand-off is claimed atomically (see {@see self::claim()}), so the after-commit
 *     job and the scheduled sweep can both be looking at the same row and only one of
 *     them sends it.
 *  3. Retries are bounded by `max_attempts`, after which the row is parked `failed`
 *     with the transport's error text and only a human (resend) moves it again.
 *
 * Copy is rendered at enqueue time and stored, so the outbox row and the email a
 * customer received can never disagree; a manual resend re-renders from the stored
 * variables against the CURRENT template, which is the point of keeping `vars`.
 */
final class Outbox
{
    /** A claimed row is left alone for at least this long, whichever retry curve applies. */
    private const LEASE_MIN_SECONDS = 300;

    public function __construct(
        private readonly Templates $templates,
        private readonly Preferences $preferences,
        private readonly TemplateRenderer $renderer,
    ) {}

    /**
     * Queue one template to one recipient on every channel that can carry it.
     *
     * The two skips here are the customer's choice and the operator's choice, and they
     * are the only ways a message is not created: an opted-out channel and a channel
     * this install cannot send on produce no row at all, exactly as
     * `enqueueOutboxNotifications()` behaves, while anything that is created is
     * accounted for to a terminal status.
     *
     * @param  array<string, mixed>  $vars  template tokens (see TemplateRenderer::variables())
     * @param  array{locale?: string|null, userId?: int|string|null, email?: string|null, phone?: string|null, relatedEntityType?: string|null, relatedEntityId?: string|null}  $context
     * @return list<OutboxMessage>
     */
    public function enqueue(NotificationTemplateKey $key, array $vars, array $context = []): array
    {
        $locale = $this->locale($context['locale'] ?? null);
        $template = $this->templates->resolve($key);
        $userId = isset($context['userId']) && $context['userId'] !== '' && $context['userId'] !== null
            ? (int) $context['userId']
            : null;
        $email = self::email($context['email'] ?? null);
        $phone = self::phone($context['phone'] ?? null);
        $preference = $this->preferences->find($userId, $email, $phone);
        $group = $key->eventGroup();

        // One canonical variable map per enqueue: it is what the row renders from now
        // and what a later resend renders from, so both use the same strings.
        $resolved = $this->renderer->variables($locale, $vars);
        $created = [];

        foreach ([NotificationChannel::Email, NotificationChannel::Sms] as $channel) {
            $recipient = $channel === NotificationChannel::Email ? $email : $phone;

            if ($recipient === null || ! $this->preferences->allows($preference, $group, $channel)) {
                continue;
            }

            if (! $this->channelEnabled($channel)) {
                continue;
            }

            $rendered = $this->renderer->render($template, $channel, $locale, $resolved);

            $message = OutboxMessage::query()->create([
                'channel' => $channel->value,
                'recipient' => $recipient,
                'recipient_norm' => $channel === NotificationChannel::Email
                    ? mb_strtolower($recipient)
                    : Phone::normalize($recipient),
                'user_id' => $userId,
                'template_key' => $key->value,
                'locale' => $locale,
                'subject' => $rendered['subject'] !== null ? mb_substr($rendered['subject'], 0, 255) : null,
                'body' => $rendered['body'],
                'vars' => $resolved,
                'status' => OutboxStatus::Queued->value,
                'attempts' => 0,
                'available_at' => Carbon::now(),
                'related_entity_type' => self::token($context['relatedEntityType'] ?? null, 30),
                'related_entity_id' => self::token($context['relatedEntityId'] ?? null, 64),
            ]);

            if (trim($rendered['body']) === '') {
                // Nothing to send: recorded as a failure with a reason instead of an
                // empty email or a row that quietly sits in `queued` forever.
                $this->park($message, 'The template has no copy for this channel and locale.');
            } else {
                DeliverOutboxMessage::dispatch($message->uuid);
            }

            $created[] = $message;
        }

        return $created;
    }

    /**
     * Hand one row to the transport. Safe to call twice for the same row: the loser of
     * the claim returns without sending, and an already-terminal row is left alone.
     */
    public function deliver(OutboxMessage $message): OutboxMessage
    {
        if ($message->status !== OutboxStatus::Queued) {
            return $message;
        }

        if (! $this->claim($message)) {
            return $message->refresh();
        }

        try {
            $transportId = $this->send($message);
        } catch (Throwable $e) {
            return $this->recordFailure($message, self::describe($e));
        }

        $message->forceFill([
            'status' => OutboxStatus::Sent->value,
            'sent_at' => Carbon::now(),
            'error' => null,
            'transport_message_id' => $transportId,
            'available_at' => null,
        ])->save();

        $this->audit(AuditEvent::NotificationSent, $message, [
            'channel' => $message->channel->value,
            'templateKey' => $message->template_key->value,
            'transportMessageId' => $transportId,
            'attempts' => (int) $message->attempts,
        ]);

        return $message;
    }

    /**
     * Re-queue a message as a NEW row.
     *
     * A new row (not a mutation of the old one) is what keeps the trail honest: the
     * first attempt keeps its own outcome, and the resend carries
     * `resent_count + 1` so an operator can see a message that needed handing twice.
     * Copy is re-rendered from the stored variables against the current template, so
     * fixing the wording and resending actually sends the fix.
     */
    public function resend(OutboxMessage $original, ?User $actor = null): OutboxMessage
    {
        $key = $original->template_key;
        $locale = $this->locale($original->locale);
        $vars = (array) ($original->vars ?? []);
        $template = $this->templates->resolve($key);
        $rendered = $this->renderer->render($template, $original->channel, $locale, $vars);

        $body = trim($rendered['body']) !== '' ? $rendered['body'] : $original->body;
        $subject = $original->channel === NotificationChannel::Sms
            ? null
            : (trim((string) $rendered['subject']) !== '' ? $rendered['subject'] : $original->subject);

        $message = OutboxMessage::query()->create([
            'channel' => $original->channel->value,
            'recipient' => $original->recipient,
            'recipient_norm' => $original->recipient_norm,
            'user_id' => $original->user_id,
            'template_key' => $key->value,
            'locale' => $locale,
            'subject' => $subject !== null ? mb_substr($subject, 0, 255) : null,
            'body' => $body,
            'vars' => $vars,
            'status' => OutboxStatus::Queued->value,
            'attempts' => 0,
            'resent_count' => (int) $original->resent_count + 1,
            'available_at' => Carbon::now(),
            'related_entity_type' => $original->related_entity_type,
            'related_entity_id' => $original->related_entity_id,
        ]);

        $this->audit(AuditEvent::OutboxMessageResent, $message, [
            'originalId' => $original->uuid,
            'channel' => $message->channel->value,
            'templateKey' => $key->value,
            'actor' => $actor?->name,
        ], $actor);

        if (trim($body) === '') {
            $this->park($message, 'The template has no copy for this channel and locale.');
        } else {
            DeliverOutboxMessage::dispatch($message->uuid);
        }

        return $message;
    }

    /**
     * Resilience pass: hand every due row to the queue. Dispatching is cheap and the
     * claim in {@see self::deliver()} is what makes the second hand-off harmless, so a
     * stalled worker costs a delay and never a duplicate email.
     */
    public function drain(int $limit = 25): int
    {
        $uuids = OutboxMessage::query()->due()->limit($limit)->pluck('uuid')->all();

        foreach ($uuids as $uuid) {
            DeliverOutboxMessage::dispatch((string) $uuid);
        }

        return count($uuids);
    }

    /**
     * Admin ledger filter — the shape of `filterOutboxRows()` in the mock, expressed as
     * a query so the list can be paginated in the database instead of in a browser.
     *
     * @param  array{channel?: string|null, status?: string|null, templateKey?: string|null, from?: string|null, to?: string|null, q?: string|null}  $filters
     * @return Builder<OutboxMessage>
     */
    public function query(array $filters = []): Builder
    {
        $query = OutboxMessage::query();
        $channel = (string) ($filters['channel'] ?? '');
        $status = (string) ($filters['status'] ?? '');
        $templateKey = (string) ($filters['templateKey'] ?? '');

        if (in_array($channel, NotificationChannel::values(), true)) {
            $query->where('channel', $channel);
        }

        if (in_array($status, OutboxStatus::values(), true)) {
            $query->where('status', $status);
        }

        if (NotificationTemplateKey::tryFrom($templateKey) !== null) {
            $query->where('template_key', $templateKey);
        }

        $from = self::dateBound($filters['from'] ?? null, false);

        if ($from !== null) {
            $query->where('created_at', '>=', $from);
        }

        // `to` is inclusive of the whole day, matching `…T23:59:59.999Z` in the client.
        $to = self::dateBound($filters['to'] ?? null, true);

        if ($to !== null) {
            $query->where('created_at', '<=', $to);
        }

        $search = trim((string) ($filters['q'] ?? ''));

        if ($search !== '') {
            // The screen's filter is a substring match, so a % or _ the operator typed is a
            // character and not a wildcard. Escaping only means something when the LIKE says
            // which character escapes it: SQLite reads a bare backslash literally, so without
            // ESCAPE a search for `order_shipped` would ask for a backslash and find nothing.
            $like = '%'.addcslashes($search, '\\%_').'%';

            $query->where(function (Builder $inner) use ($like): void {
                foreach (['recipient', 'subject', 'body', 'template_key', 'related_entity_id', 'uuid'] as $column) {
                    $inner->orWhereRaw($column." LIKE ? ESCAPE '\\'", [$like]);
                }
            });
        }

        return $query->orderByDesc('id');
    }

    /**
     * Everything addressed to this customer — signed-in rows plus rows that only know
     * the email or the normalized phone they typed at checkout. Same three-way match as
     * `getMyMessageHistory()`, served off `recipient_norm`.
     *
     * @return Builder<OutboxMessage>
     */
    public function forRecipient(?int $userId, ?string $email = null, ?string $phone = null): Builder
    {
        $email = self::email($email);
        $phoneKey = Phone::key($phone);

        return OutboxMessage::query()
            ->where(function (Builder $query) use ($userId, $email, $phoneKey): void {
                if ($userId !== null) {
                    $query->orWhere('user_id', $userId);
                }

                if ($email !== null) {
                    $query->orWhere(fn (Builder $inner) => $inner
                        ->where('channel', NotificationChannel::Email->value)
                        ->where('recipient_norm', $email));
                }

                if ($phoneKey !== null) {
                    $query->orWhere(fn (Builder $inner) => $inner
                        ->where('channel', NotificationChannel::Sms->value)
                        ->where('recipient_norm', $phoneKey));
                }
            })
            ->orderByDesc('id');
    }

    /**
     * Claim a row for one attempt: bump `attempts` and push `available_at` past the
     * lease in the same statement, so concurrent hand-offs cannot both win and both
     * send. Returns false when the row was already taken or already terminal.
     */
    private function claim(OutboxMessage $message): bool
    {
        $claimed = OutboxMessage::query()
            ->where('id', $message->id)
            ->where('status', OutboxStatus::Queued->value)
            ->where(fn (Builder $query) => $query
                ->whereNull('available_at')
                ->orWhere('available_at', '<=', Carbon::now()))
            ->update([
                'attempts' => (int) $message->attempts + 1,
                'available_at' => Carbon::now()->addSeconds(self::backoff((int) $message->attempts + 1)),
            ]);

        if ($claimed === 1) {
            $message->refresh();

            return true;
        }

        return false;
    }

    /**
     * @return string|null the transport's own message id, when it gave one
     */
    private function send(OutboxMessage $message): ?string
    {
        if ($message->channel !== NotificationChannel::Email) {
            // There is no SMS gateway in this install. The channel is modelled because
            // the customer-facing preference screen offers it, but turning it on
            // without a provider must fail visibly — recording `sent` here would be
            // the exact thing §3 forbids.
            throw new \RuntimeException(
                'No SMS gateway is configured for this install, so the message was not sent.',
            );
        }

        $sent = Mail::send(new OutboxMail(
            outboxUuid: (string) $message->uuid,
            recipient: (string) $message->recipient,
            subjectLine: (string) $message->subject,
            body: (string) $message->body,
            fromAddress: self::string(config('lumex.communication.outbox.mail_from')),
            fromName: self::string(config('lumex.communication.outbox.mail_from_name')),
        ));

        return $sent instanceof SentMessage ? $sent->getMessageId() : null;
    }

    /** Retry or park, carrying the transport's own words into the ledger. */
    private function recordFailure(OutboxMessage $message, string $reason): OutboxMessage
    {
        $max = max(1, (int) config('lumex.communication.outbox.max_attempts', 4));
        $attempts = (int) $message->attempts;
        $parked = $attempts >= $max;

        $message->forceFill([
            'status' => $parked ? OutboxStatus::Failed->value : OutboxStatus::Queued->value,
            'error' => mb_substr($reason, 0, 1000),
            'available_at' => $parked ? null : Carbon::now()->addSeconds(self::backoff($attempts)),
        ])->save();

        if ($parked) {
            $this->audit(AuditEvent::NotificationFailed, $message, [
                'channel' => $message->channel->value,
                'templateKey' => $message->template_key->value,
                'attempts' => $attempts,
                'reason' => mb_substr($reason, 0, 300),
            ]);
        }

        return $message;
    }

    /** Record a message that never reached a transport at all (no copy to send). */
    private function park(OutboxMessage $message, string $reason): OutboxMessage
    {
        $message->forceFill([
            'status' => OutboxStatus::Failed->value,
            'error' => mb_substr($reason, 0, 1000),
            'available_at' => null,
        ])->save();

        $this->audit(AuditEvent::NotificationFailed, $message, [
            'channel' => $message->channel->value,
            'templateKey' => $message->template_key->value,
            'reason' => mb_substr($reason, 0, 300),
        ]);

        return $message;
    }

    private function channelEnabled(NotificationChannel $channel): bool
    {
        $key = $channel === NotificationChannel::Email ? 'email_enabled' : 'sms_enabled';

        return (bool) config("lumex.communication.outbox.{$key}", false);
    }

    private function backoff(int $attempt): int
    {
        $base = max(1, (int) config('lumex.communication.outbox.backoff_base_seconds', 30));

        return max(self::LEASE_MIN_SECONDS, $base * (2 ** max(0, $attempt - 1)));
    }

    /**
     * A send that leaves the building is attributable, so its outcome is one audit row
     * (not one per retry — the outbox row already carries the attempt history). There
     * is usually no request in a queue worker, so the actor is the system.
     *
     * @param  array<string, mixed>  $metadata
     */
    private function audit(AuditEvent $event, OutboxMessage $message, array $metadata, ?User $actor = null): void
    {
        $actor ??= request()->user() instanceof User ? request()->user() : null;

        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $actor?->id,
            'actor_email' => $actor?->email,
            'target_user_id' => $message->user_id,
            'target_type' => 'outbox',
            'target_id' => (string) $message->uuid,
            'event' => $event->value,
            'request_id' => self::string(request()->attributes->get(AssignRequestId::ATTRIBUTE)),
            'ip_address' => self::string(request()->ip()),
            'user_agent' => ($ua = request()->userAgent()) !== null ? mb_substr($ua, 0, 512) : null,
            'metadata' => $metadata,
        ]);
    }

    private function locale(mixed $preferred): string
    {
        $supported = (array) config('lumex.locales', ['hy', 'ru']);
        $candidate = is_string($preferred) && $preferred !== '' ? $preferred : app()->getLocale();

        return in_array($candidate, $supported, true)
            ? $candidate
            : (string) config('lumex.default_locale', $supported[0] ?? 'hy');
    }

    private static function email(mixed $value): ?string
    {
        $email = mb_strtolower(trim((string) $value));

        return $email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) !== false
            ? mb_substr($email, 0, 190)
            : null;
    }

    private static function phone(mixed $value): ?string
    {
        $phone = trim((string) $value);

        return Phone::key($phone) !== null ? mb_substr($phone, 0, 40) : null;
    }

    private static function token(mixed $value, int $limit): ?string
    {
        $token = trim((string) $value);

        return $token !== '' ? mb_substr($token, 0, $limit) : null;
    }

    private static function string(mixed $value): ?string
    {
        return is_string($value) && $value !== '' ? $value : null;
    }

    /** @param  string|null  $date  `Y-m-d` or a full ISO-8601 timestamp */
    private static function dateBound(?string $date, bool $endOfDay): ?Carbon
    {
        $value = trim((string) $date);

        if ($value === '') {
            return null;
        }

        try {
            $carbon = Carbon::parse($value);
        } catch (Throwable) {
            return null;
        }

        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1
            ? ($endOfDay ? $carbon->endOfDay() : $carbon->startOfDay())
            : $carbon;
    }

    private static function describe(Throwable $e): string
    {
        $message = trim($e->getMessage());

        return $message !== '' ? $message : $e::class;
    }
}
