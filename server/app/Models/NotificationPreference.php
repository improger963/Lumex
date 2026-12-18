<?php

namespace App\Models;

use App\Enums\NotificationEventGroup;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/**
 * A customer's channel opt-ins (V9 §3).
 *
 * Identity is triple-valued (user, email, normalized phone) because the same
 * person is reachable before, during and after sign-in: an order placed as a
 * guest must honour the preferences of the account they later create with the
 * same address. NotificationCenter owns that resolution; this model normalizes the
 * phone with {@see Phone} on write so `+374 99 12 34 56` and `37499123456` cannot
 * become two different subscriptions.
 */
class NotificationPreference extends Model
{
    protected $table = 'notification_preferences';

    protected $fillable = [
        'uuid', 'user_id', 'email', 'phone', 'phone_digits', 'channels',
    ];

    protected function casts(): array
    {
        return ['channels' => 'array'];
    }

    protected static function booted(): void
    {
        static::creating(function (self $pref): void {
            $pref->uuid ??= (string) Str::uuid();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /**
     * Merged over the defaults so a partially-filled row can never silence a
     * channel the customer never switched off.
     *
     * @return array<string, array{email: bool, sms: bool}>
     */
    public function channelsOrDefault(): array
    {
        $stored = (array) ($this->channels ?? []);
        $out = [];

        foreach (NotificationEventGroup::defaultChannels() as $group => $defaults) {
            $row = (array) ($stored[$group] ?? []);
            $out[$group] = [
                'email' => (bool) ($row['email'] ?? $defaults['email']),
                'sms' => (bool) ($row['sms'] ?? $defaults['sms']),
            ];
        }

        return $out;
    }

    /** Is this group allowed on this channel for this recipient? */
    public function allows(NotificationEventGroup $group, string $channel): bool
    {
        return (bool) ($this->channelsOrDefault()[$group->value][$channel] ?? true);
    }
}
