<?php

namespace App\Models;

use App\Enums\PromotionStatus;
use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Unified promotion (Backend V5 §12 — §17).
 *
 * Product discounts, category/brand promo rules, campaigns and daily offers are
 * ONE entity here; the pricing engine reads promotions through this model only.
 * Stored status is operator intent — `effectiveStatus()` layers the
 * starts_at/ends_at window on top, evaluated directly (UTC storage, business
 * timezone display) so correctness never depends on a scheduler (§17).
 */
class Promotion extends Model
{
    use HasTranslations, SoftDeletes;

    protected $fillable = [
        'reference', 'status', 'priority', 'is_exclusive', 'starts_at', 'ends_at',
        'is_daily_offer', 'display_priority', 'media_ref',
        'usage_limit', 'per_customer_limit', 'used_count', 'internal_notes', 'version',
        'activated_at', 'paused_at', 'archived_at', 'created_by', 'updated_by',
    ];

    protected $hidden = ['internal_notes', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return [
            'status' => PromotionStatus::class,
            'priority' => 'integer',
            'is_exclusive' => 'boolean',
            'starts_at' => 'immutable_datetime',
            'ends_at' => 'immutable_datetime',
            'is_daily_offer' => 'boolean',
            'display_priority' => 'integer',
            'usage_limit' => 'integer',
            'per_customer_limit' => 'integer',
            'used_count' => 'integer',
            'version' => 'integer',
            'activated_at' => 'datetime',
            'paused_at' => 'datetime',
            'archived_at' => 'datetime',
        ];
    }

    /** @return HasMany<PromotionTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(PromotionTranslation::class);
    }

    /** @return HasMany<PromotionTarget> */
    public function targets(): HasMany
    {
        return $this->hasMany(PromotionTarget::class);
    }

    /** @return HasMany<PromotionCondition> */
    public function conditions(): HasMany
    {
        return $this->hasMany(PromotionCondition::class);
    }

    /** @return HasMany<PromotionBenefit> */
    public function benefits(): HasMany
    {
        return $this->hasMany(PromotionBenefit::class);
    }

    /** @return HasMany<PromotionUsage> */
    public function usages(): HasMany
    {
        return $this->hasMany(PromotionUsage::class);
    }

    /** @return BelongsTo<User> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /**
     * Hydrate the rule set that was just written.
     *
     * PromotionResource renders `targets` / `conditions` / `benefits` only when the
     * relations are already loaded (Model::shouldBeStrict() forbids lazy loads), so a
     * write response that skips this hands the operator `null` rule rows back for a
     * campaign that really was saved — the client then cannot confirm the persisted
     * discount at all (BUG-017). `setTranslations()` unsets the translation relation
     * to observe its own write, so it has to be (re)loaded here too.
     */
    public function loadRuleSet(): static
    {
        return $this->load(['translations', 'targets', 'conditions', 'benefits']);
    }

    /** Lifecycle state including the effective window (§17). */
    public function effectiveStatus(?\DateTimeInterface $at = null): PromotionStatus
    {
        $ts = $at === null ? null : $at->getTimestamp();

        return $this->status->effective(
            $this->starts_at?->getTimestamp(),
            $this->ends_at?->getTimestamp(),
            $ts,
        );
    }

    /** Rows that may influence a price at $at, any priority order (§13). */
    public function scopePricable(Builder $query, ?\DateTimeInterface $at = null): Builder
    {
        $at ??= now();

        return $query->whereIn('status', [PromotionStatus::Active, PromotionStatus::Scheduled])
            ->where(fn (Builder $q) => $q->whereNull('starts_at')->orWhere('starts_at', '<=', $at))
            ->where(fn (Builder $q) => $q->whereNull('ends_at')->orWhere('ends_at', '>', $at));
    }

    /** Usage headroom check; per-customer caps are evaluated with usage rows. */
    public function hasCapacity(?int $customerUses = null): bool
    {
        if ($this->usage_limit !== null && $this->used_count >= $this->usage_limit) {
            return false;
        }

        return $this->per_customer_limit === null || ($customerUses ?? 0) < $this->per_customer_limit;
    }
}
