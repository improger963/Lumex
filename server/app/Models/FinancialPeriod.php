<?php

namespace App\Models;

use App\Enums\FinancialPeriodStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * V8 Finance §34 — Financial period.
 *
 * Governs the open/closing/closed lifecycle the FinanceEngine enforces before
 * any posting. Boundaries are inclusive business dates (Asia/Yerevan semantics);
 * the closed/reopened timestamps are UTC. Period history is preserved, never
 * rewritten (§34).
 */
class FinancialPeriod extends Model
{
    protected $table = 'financial_periods';

    protected $fillable = [
        'uuid', 'code', 'name', 'starts_at', 'ends_at', 'status',
        'closed_at', 'closed_by', 'reopened_at', 'reopened_by', 'notes', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => FinancialPeriodStatus::class,
            'starts_at' => 'date',
            'ends_at' => 'date',
            'closed_at' => 'datetime',
            'reopened_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $period): void {
            $period->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<User> */
    public function closedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'closed_by');
    }

    /** @return HasMany<FinancialJournalEntry> */
    public function entries(): HasMany
    {
        return $this->hasMany(FinancialJournalEntry::class, 'financial_period_id');
    }

    public function acceptsPostings(): bool
    {
        return $this->status?->acceptsPostings() ?? false;
    }

    /** True when the given UTC instant falls inside this period's business dates. */
    public function covers($at): bool
    {
        $date = $at instanceof \DateTimeInterface ? $at : Carbon::parse($at);

        return $date->betweenIncluded($this->starts_at, $this->ends_at);
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeOpen(Builder $query): void
    {
        $query->where('status', FinancialPeriodStatus::Open->value);
    }

    /**
     * @param  Builder<static>  $query
     */
    public function scopeCovering(Builder $query, $at): void
    {
        $date = $at instanceof \DateTimeInterface ? $at : Carbon::parse($at);
        $day = $date->format('Y-m-d');

        $query->where('starts_at', '<=', $day)->where('ends_at', '>=', $day);
    }
}
