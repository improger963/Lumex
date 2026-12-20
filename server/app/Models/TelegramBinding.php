<?php

namespace App\Models;

use App\Enums\TelegramCategory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One linked staff Telegram chat (Telegram Business Notification Center).
 *
 * A binding is proof that a VERIFIED webhook update arrived from this chat
 * together with a valid single-use code issued by an authenticated staff
 * account — nothing else can create one. It is a status, not a record that is
 * deleted: revoking flips `status` to `revoked`, so "who was linked when" stays
 * answerable from the ledger.
 *
 * `categories` is the per-binding switch map ({orders: true, …}) in the wire
 * shape of {@see TelegramCategory}; an absent key means on.
 */
class TelegramBinding extends Model
{
    public const STATUS_ACTIVE = 'active';

    public const STATUS_REVOKED = 'revoked';

    protected $table = 'telegram_bindings';

    protected $fillable = [
        'uuid', 'user_id', 'chat_id', 'username', 'first_name', 'locale',
        'categories', 'summary_enabled', 'status', 'last_inbound_at',
        'linked_at', 'revoked_at',
        // The bot identity this chat was verified through (Dynamic Admin
        // Configuration): a binding linked to an older bot is stale and must
        // never receive deliveries from a replacement bot.
        'bot_id',
    ];

    protected function casts(): array
    {
        return [
            'categories' => 'array',
            'summary_enabled' => 'boolean',
            'last_inbound_at' => 'datetime',
            'linked_at' => 'datetime',
            'revoked_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $binding): void {
            $binding->uuid ??= (string) Str::uuid();
        });
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /** @return BelongsTo<User, self> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @param  Builder<self>  $query */
    public function scopeActive(Builder $query): void
    {
        $query->where('status', self::STATUS_ACTIVE);
    }

    /**
     * The category gate for this binding: a stored map answers for itself, an
     * absent key (or an absent map) means on — the same direction as the
     * customer preference defaults, so linking an account never silences
     * anything nobody switched off.
     */
    public function allowsCategory(string $category): bool
    {
        $map = (array) ($this->categories ?? []);

        return (bool) ($map[$category] ?? true);
    }
}
