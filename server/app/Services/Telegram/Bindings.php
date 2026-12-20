<?php

namespace App\Services\Telegram;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Models\TelegramBinding;
use App\Models\TelegramBindingCode;
use App\Models\User;
use App\Support\RbacResolver;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Secure staff ↔ Telegram linking (Telegram Business Notification Center §4).
 *
 * The trust chain has exactly two ends and nothing in between is trusted:
 *
 *  - ISSUING: only an authenticated staff account (verified by the route's
 *    `can.permission:settings` gate or the account screen for one's own chat)
 *    can issue a linking code. The plaintext exists once — in the issuing
 *    response — and only its SHA-256 hash is stored, so a database leak hands
 *    out nothing usable. Codes are short-lived and single-use.
 *  - CONSUMING: only a VERIFIED webhook update (shared-secret header, checked
 *    in {@see WebhookHandler}) carrying `/connect <code>` can bind a chat.
 *    The Telegram identity comes from the verified update object, never from
 *    any caller-supplied field.
 *
 * A binding is a status, not a record: unlinking flips `status` to `revoked`,
 * so "who was linked when" stays answerable, and the unique `chat_id` means a
 * re-link takes the chat over instead of forking deliveries.
 */
final class Bindings
{
    /** How many unconsumed codes one staff account may hold at a time. */
    private const MAX_OPEN_CODES = 3;

    public function __construct(private readonly RbacResolver $rbac) {}

    /**
     * Issue a single-use linking code for a staff account. The plaintext is
     * returned ONCE; only the hash is persisted. Existing open codes for the
     * same user are consumed so a lost code cannot linger usable.
     *
     * @return array{code: string, expires_at: Carbon}
     */
    public function issueCode(User $user): array
    {
        // Supersede open codes: an operator who re-issues is telling us the old
        // one is lost, and leaving it valid would widen the exposure window.
        TelegramBindingCode::query()
            ->where('user_id', $user->id)
            ->whereNull('used_at')
            ->update(['used_at' => Carbon::now()]);

        $plaintext = strtoupper(bin2hex(random_bytes(4))); // 8 hex chars, unambiguous to type
        $ttl = max(1, (int) config('lumex.communication.telegram.binding_code_ttl_minutes', 15));

        $code = TelegramBindingCode::query()->create([
            'user_id' => $user->id,
            'code_hash' => hash('sha256', $plaintext),
            'expires_at' => Carbon::now()->addMinutes($ttl),
        ]);

        AuditLogWrite::telegram(AuditEvent::TelegramBindingCodeIssued, $code->uuid, $user, [
            'expiresAt' => $code->expires_at->toIso8601String(),
        ], $user->id);

        return ['code' => $plaintext, 'expires_at' => $code->expires_at];
    }

    /**
     * Consume a code on a verified webhook update and (re)link the chat.
     * Returns the bound chat's binding, or null when the code is unknown,
     * spent, expired, mis-typed or its owner is no longer an active account —
     * every failure path is a plain null so the webhook can answer with a
     * neutral "could not link" message and never reveal WHICH part failed (an
     * attacker probing codes learns nothing).
     *
     * The owner is whoever ISSUED the code: the hash is unique, so the row
     * itself identifies the staff account — no caller-supplied identity is
     * involved at any point (§4).
     *
     * @param  array{id: int, username?: string|null, first_name?: string|null}  $chat  the VERIFIED update's chat object
     */
    public function consumeCode(string $code, array $chat, ?string $locale = null): ?TelegramBinding
    {
        $code = trim($code);

        if ($code === '' || strlen($code) > 16) {
            return null;
        }

        $row = TelegramBindingCode::query()
            ->where('code_hash', hash('sha256', $code))
            ->first();

        if ($row === null) {
            return null;
        }

        if (! $row->isConsumable()) {
            $row->attempts = (int) $row->attempts + 1;
            $row->save();

            return null;
        }

        $user = $row->user;

        // The issuer must still be an active, unblocked account at the moment of
        // linking — a code issued before a suspension must not resurrect access.
        if ($user === null || $user->status !== AccountStatus::Active || $user->isBlocked()) {
            return null;
        }

        return DB::transaction(function () use ($row, $user, $chat, $locale): TelegramBinding {
            $row->forceFill(['used_at' => Carbon::now()])->save();

            // Stamp the bot identity this chat is linking THROUGH: a queued
            // message can then never be delivered by a replacement bot to a
            // stale binding ({@see Transport}).
            $botId = TelegramConfig::resolve()['botId'];

            // One chat serves exactly one staff account: a re-link takes the
            // existing row over (reactivating it) rather than forking deliveries
            // across two users.
            $binding = TelegramBinding::query()->firstOrNew(['chat_id' => (string) $chat['id']]);
            $binding->fill([
                'user_id' => $user->id,
                'username' => isset($chat['username']) ? mb_substr((string) $chat['username'], 0, 64) : null,
                'first_name' => isset($chat['first_name']) ? mb_substr((string) $chat['first_name'], 0, 120) : null,
                'locale' => in_array($locale, ['hy', 'ru'], true) ? $locale : 'hy',
                'status' => TelegramBinding::STATUS_ACTIVE,
                'bot_id' => $botId,
                'linked_at' => Carbon::now(),
                'revoked_at' => null,
            ]);

            if ($binding->exists) {
                $binding->save();
            } else {
                $binding->summary_enabled = true;
                $binding->save();
            }

            AuditLogWrite::telegram(AuditEvent::TelegramBindingLinked, $binding->uuid, $user, [
                'chatIdHash' => substr(hash('sha256', (string) $chat['id']), 0, 16),
                'relinked' => ! $binding->wasRecentlyCreated,
            ], $user->id);

            return $binding;
        });
    }

    /**
     * Revoke a binding. `byStaff` is an admin acting from the interface;
     * otherwise the action came from the verified webhook (`/disconnect`) and
     * the binding's own user is the actor.
     */
    public function revoke(TelegramBinding $binding, ?User $byStaff = null): TelegramBinding
    {
        if ($binding->status === TelegramBinding::STATUS_REVOKED) {
            return $binding;
        }

        $binding->forceFill([
            'status' => TelegramBinding::STATUS_REVOKED,
            'revoked_at' => Carbon::now(),
        ])->save();

        AuditLogWrite::telegram(AuditEvent::TelegramBindingRevoked, $binding->uuid, $byStaff ?? $binding->user, [
            'chatIdHash' => substr(hash('sha256', (string) $binding->chat_id), 0, 16),
            'initiatedBy' => $byStaff !== null ? 'staff' : 'telegram',
        ], $binding->user_id);

        return $binding;
    }

    /**
     * Per-binding notification preferences (categories + daily summary +
     * locale). Only the owning staff member or a settings-capable admin may
     * change them — enforced by the route layer; this service only writes.
     *
     * @param  array{categories?: array<string, bool>|null, summary_enabled?: bool|null, locale?: string|null}  $payload
     */
    public function updatePreferences(TelegramBinding $binding, array $payload, User $actor): TelegramBinding
    {
        if (isset($payload['categories']) && is_array($payload['categories'])) {
            $binding->categories = SettingsService::categoryMap($payload['categories']);
        }

        if (array_key_exists('summary_enabled', $payload) && $payload['summary_enabled'] !== null) {
            $binding->summary_enabled = (bool) $payload['summary_enabled'];
        }

        if (isset($payload['locale']) && in_array($payload['locale'], ['hy', 'ru'], true)) {
            $binding->locale = (string) $payload['locale'];
        }

        $binding->save();

        AuditLogWrite::telegram(AuditEvent::TelegramBindingPreferencesUpdated, $binding->uuid, $actor, [
            'categories' => $binding->categories,
            'summaryEnabled' => (bool) $binding->summary_enabled,
            'locale' => $binding->locale,
        ], $binding->user_id);

        return $binding;
    }

    /**
     * Whether this staff account may issue codes at all: an active, unblocked
     * account. Capability is checked by the route gate (`settings` for the
     * admin screen); the account screen path lets any authenticated staff link
     * their own chat, which is the §4 minimum for recipients.
     */
    public function mayIssue(User $user): bool
    {
        return $user->status === AccountStatus::Active && ! $user->isBlocked();
    }

    /** @return list<TelegramBindingCode> open (unconsumed, unexpired) codes for a user */
    public function openCodes(User $user): array
    {
        return TelegramBindingCode::query()
            ->where('user_id', $user->id)
            ->whereNull('used_at')
            ->where('expires_at', '>', Carbon::now())
            ->orderByDesc('id')
            ->limit(self::MAX_OPEN_CODES)
            ->get()
            ->all();
    }
}
