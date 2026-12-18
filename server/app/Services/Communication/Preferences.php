<?php

namespace App\Services\Communication;

use App\Enums\AuditEvent;
use App\Enums\NotificationChannel;
use App\Enums\NotificationEventGroup;
use App\Http\Middleware\AssignRequestId;
use App\Models\AuditLog;
use App\Models\NotificationPreference;
use App\Models\User;
use App\Support\Phone;
use Illuminate\Support\Carbon;

/**
 * Channel opt-ins, resolved the way the customer expects (V9 §3).
 *
 * Port of `resolveCustomerPreferences()` in client/src/services/mockApiCommunication.ts:
 * identity is looked up user → email → normalized phone, and an unknown recipient is
 * ALL CHANNELS ON. The direction of that default is the whole point — a customer who
 * never opened the preferences screen must still receive their order confirmation,
 * while someone who switched a channel off must genuinely stop receiving it.
 *
 * Only a signed-in customer owns a row (`notification_preferences.user_id` is unique),
 * so a guest's opt-ins are resolved from the email/phone they typed and are adopted by
 * their account the moment they sign up with it. Nothing is written on a read.
 */
final class Preferences
{
    /**
     * Lookup order matches the client: user id, then lowercased email, then phone
     * compared through {@see Phone::key()} so "+374 99 12 34 56" and "37499123456"
     * are one subscription and not two.
     */
    public function find(?int $userId, ?string $email = null, ?string $phone = null): ?NotificationPreference
    {
        if ($userId !== null) {
            $byUser = NotificationPreference::query()->where('user_id', $userId)->first();

            if ($byUser !== null) {
                return $byUser;
            }
        }

        $cleanEmail = mb_strtolower(trim((string) $email));

        if ($cleanEmail !== '') {
            $byEmail = NotificationPreference::query()
                ->where('email', $cleanEmail)
                ->orderByDesc('updated_at')
                ->first();

            if ($byEmail !== null) {
                return $byEmail;
            }
        }

        $key = Phone::key($phone);

        if ($key !== null) {
            $byPhone = NotificationPreference::query()
                ->where('phone_digits', $key)
                ->orderByDesc('updated_at')
                ->first();

            if ($byPhone !== null) {
                return $byPhone;
            }
        }

        return null;
    }

    /**
     * Gate for one enqueue. A missing row is "no preference recorded", which means
     * every channel stays on; a stored row answers for itself, merged over the
     * defaults so a partially-filled column cannot silence a channel nobody switched
     * off.
     */
    public function allows(
        ?NotificationPreference $preference,
        NotificationEventGroup $group,
        NotificationChannel $channel,
    ): bool {
        return $preference === null
            || $preference->allows($group, $channel->value);
    }

    /**
     * @return array<string, array{email: bool, sms: bool}>
     */
    public function channels(?NotificationPreference $preference): array
    {
        return $preference?->channelsOrDefault() ?? NotificationEventGroup::defaultChannels();
    }

    /**
     * Wire shape for NotificationPreferences in client/src/services/types.ts.
     *
     * `id` follows the client's own convention (`pref-<userId>`, `pref-guest`) rather
     * than the row uuid: the client never addresses a preference row by id — it reads
     * and replaces its own preferences — so returning a uuid would be a second,
     * different-looking identifier for the same thing in the same screens.
     *
     * @return array<string, mixed>
     */
    public function wire(?NotificationPreference $preference, ?User $user = null): array
    {
        $channels = $this->channels($preference);
        $email = $preference?->email ?? ($user !== null ? mb_strtolower(trim((string) $user->email)) : null);
        $phone = $preference?->phone ?? ($user?->getAttribute('phone'));
        $userId = $preference?->user_id ?? $user?->id;

        $out = [
            'id' => $userId !== null ? 'pref-'.$userId : 'pref-guest',
            'updatedAt' => ($preference?->updated_at ?? now())->format(DATE_ATOM),
        ];

        if ($userId !== null) {
            $out['userId'] = (string) $userId;
        }

        if (is_string($email) && $email !== '') {
            $out['email'] = $email;
        }

        if (is_string($phone) && trim($phone) !== '') {
            $out['phone'] = trim($phone);
        }

        foreach ($channels as $group => $pair) {
            $out[$group] = ['email' => $pair['email'], 'sms' => $pair['sms']];
        }

        return $out;
    }

    /**
     * The customer's own save. Every group is written wholesale — the client always
     * posts all five, and storing a partial object would make the merge in
     * {@see NotificationPreference::channelsOrDefault()} decide on the customer's
     * behalf.
     *
     * @param  array<string, mixed>  $payload
     */
    public function update(User $user, array $payload): NotificationPreference
    {
        $phone = trim((string) $user->getAttribute('phone'));
        $channels = [];

        foreach (NotificationEventGroup::cases() as $group) {
            $row = (array) ($payload[$group->value] ?? []);
            $channels[$group->value] = [
                'email' => (bool) ($row['email'] ?? true),
                'sms' => (bool) ($row['sms'] ?? true),
            ];
        }

        $email = mb_strtolower(trim((string) $user->email));

        /** @var NotificationPreference $preference */
        $preference = NotificationPreference::query()->updateOrCreate(
            ['user_id' => $user->id],
            [
                'email' => $email !== '' ? mb_substr($email, 0, 190) : null,
                'phone' => $phone !== '' ? mb_substr($phone, 0, 40) : null,
                'phone_digits' => Phone::key($phone !== '' ? $phone : null),
                'channels' => $channels,
            ],
        );

        // Worth a row of its own: "I never got the shipping SMS" is answered by the
        // moment this customer switched that channel off. Only the channel map is
        // recorded — the contact values are already on the account and the audit log is
        // read by more people than the store's customer data should be.
        AuditLog::query()->create([
            'occurred_at' => Carbon::now(),
            'actor_id' => $user->id,
            'actor_email' => $user->email,
            'target_user_id' => $user->id,
            'target_type' => 'notificationPreference',
            'target_id' => (string) $preference->uuid,
            'event' => AuditEvent::NotificationPreferenceUpdated->value,
            'request_id' => self::string(request()->attributes->get(AssignRequestId::ATTRIBUTE)),
            'ip_address' => self::string(request()->ip()),
            'user_agent' => ($ua = request()->userAgent()) !== null ? mb_substr($ua, 0, 512) : null,
            'metadata' => ['channels' => $channels],
        ]);

        return $preference;
    }

    private static function string(mixed $value): ?string
    {
        return is_string($value) && $value !== '' ? $value : null;
    }
}
