<?php

namespace App\Models;

use App\Enums\ReceivableStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V8.2 Finance §05 / §06 — the customer receivable operational record.
 *
 * Bookkeeping index over the authoritative journal: exact minor-unit high-water
 * marks let the integration layer compute recognition/settlement deltas idempotently
 * and expose status. It never stores a balance the journal does not already prove.
 *
 * @property int $recognized_minor
 * @property int $allocated_minor
 * @property int $advanced_minor
 */
class CustomerReceivable extends Model
{
    protected $table = 'customer_receivables';

    protected $fillable = [
        'uuid', 'order_id', 'order_number', 'customer_id', 'currency',
        'recognized_minor', 'merchandise_minor', 'delivery_minor', 'tax_minor',
        'cogs_minor', 'advanced_minor', 'allocated_minor', 'refunded_minor', 'status', 'due_on', 'version',
    ];

    protected function casts(): array
    {
        return [
            'status' => ReceivableStatus::class,
            'recognized_minor' => 'integer',
            'merchandise_minor' => 'integer',
            'delivery_minor' => 'integer',
            'tax_minor' => 'integer',
            'cogs_minor' => 'integer',
            'advanced_minor' => 'integer',
            'allocated_minor' => 'integer',
            'refunded_minor' => 'integer',
            'version' => 'integer',
            'due_on' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $receivable): void {
            $receivable->uuid ??= (string) Str::uuid();
            $receivable->status ??= ReceivableStatus::Open;
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<User> */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'customer_id');
    }

    /** The unsettled portion of the recognised obligation (§05). */
    public function outstandingMinor(): int
    {
        return max(0, $this->recognized_minor - $this->allocated_minor);
    }

    /** Advance received but not yet applied against a receivable (§06). */
    public function availableAdvanceMinor(): int
    {
        return max(0, $this->advanced_minor - $this->allocated_minor);
    }

    /** Recompute and persist the operational status from the settlement marks. */
    public function refreshStatus(): void
    {
        $this->status = match (true) {
            $this->recognized_minor <= 0 => ReceivableStatus::Open,
            $this->allocated_minor >= $this->recognized_minor => ReceivableStatus::Settled,
            $this->allocated_minor > 0 => ReceivableStatus::PartiallySettled,
            default => ReceivableStatus::Open,
        };
    }
}
