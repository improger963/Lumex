<?php

namespace App\Models;

use App\Services\Telegram\SettingsService;
use App\Services\Telegram\TelegramConfig;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The single-row Telegram installation runtime state (Telegram Business
 * Notification Center §5/§8 + Dynamic Admin Configuration).
 *
 * This row is what an operator toggles from the admin interface WITHOUT
 * redeploying — the runtime kill switch, per-category defaults, the daily
 * summary schedule override and, since the dynamic configuration work, the
 * admin-managed bot credentials and webhook posture.
 *
 * Credentials stored here are ENCRYPTED at rest (Crypt / APP_KEY) and are
 * never serialized, logged or returned — {@see TelegramConfig}
 * is the only reader. Legacy env-only installs (LUMEX_TELEGRAM_ENABLED /
 * TELEGRAM_BOT_TOKEN) keep working: `credentials_source` null means the env
 * contract governs, 'database' means admin-managed credentials govern and
 * 'none' means explicitly disconnected (env fallback locked out).
 *
 * The row is created lazily by {@see SettingsService}
 * on first read; before that, `current()` answers a sane default object that
 * persists nothing.
 */
class TelegramSettings extends Model
{
    protected $table = 'telegram_settings';

    protected $fillable = [
        'enabled', 'categories', 'summary_enabled', 'summary_time',
        'updated_by', 'updated_by_id',
        // Dynamic admin configuration (encrypted secrets + honest posture).
        'bot_id', 'bot_username', 'bot_name',
        'bot_token_cipher', 'webhook_secret_cipher',
        'webhook_url', 'webhook_status', 'webhook_last_error', 'webhook_verified_at',
        'validation_status', 'last_validation_error', 'validated_at',
        'credentials_source', 'credentials_set_at',
    ];

    protected function casts(): array
    {
        return [
            'enabled' => 'boolean',
            'categories' => 'array',
            'summary_enabled' => 'boolean',
            'webhook_verified_at' => 'datetime',
            'validated_at' => 'datetime',
            'credentials_set_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<User, self> */
    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by_id');
    }

    /**
     * The category gate at installation level: an absent key (or an absent
     * map) means on — the same direction as {@see TelegramBinding::allowsCategory()},
     * so a fresh installation never silences anything nobody switched off.
     */
    public function allowsCategory(string $category): bool
    {
        $map = (array) ($this->categories ?? []);

        return (bool) ($map[$category] ?? true);
    }

    /** The effective summary delivery time: the stored override or the env default. */
    public function effectiveSummaryTime(): string
    {
        return $this->summary_time ?: (string) config('lumex.communication.telegram.summary.time', '09:00');
    }
}
