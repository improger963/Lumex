<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * V7 Return request (§32-§35): RMA lifecycle, eligibility, authorization.
 * ReturnEngine owns the full lifecycle: pending_review → approved/partially_approved/rejected
 * → awaiting_receipt → received → under_inspection → refund_pending → completed/cancelled.
 * Approval alone neither restocks nor refunds (§35). RMA numbers are unique and
 * derived from DocumentNumbers. Guest returns are supported via guest_token.
 */
class ReturnRequest extends Model
{
    protected $table = 'return_requests';

    protected $fillable = [
        'uuid', 'order_id', 'user_id', 'guest_token', 'rma_number', 'status',
        'return_type', 'reason_code', 'description', 'resolution_requested',
        'contact_name', 'contact_phone', 'contact_email', 'photos',
        'approved_by_id', 'approved_at', 'rejection_reason_code', 'completed_at', 'version',
    ];

    protected function casts(): array
    {
        return [
            'photos' => 'array',
            'approved_at' => 'datetime',
            'completed_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $request): void {
            $request->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return HasMany<ReturnItem> */
    public function items(): HasMany
    {
        return $this->hasMany(ReturnItem::class);
    }

    /** @return HasMany<ReturnReceipt> */
    public function receipts(): HasMany
    {
        return $this->hasMany(ReturnReceipt::class);
    }

    /** @return HasMany<ReturnInspection> */
    public function inspections(): HasMany
    {
        return $this->hasMany(ReturnInspection::class);
    }

    /** @return HasMany<ReturnDisposition> */
    public function dispositions(): HasMany
    {
        return $this->hasMany(ReturnDisposition::class);
    }

    /** @return HasMany<ReturnStatusHistory> */
    public function statusHistory(): HasMany
    {
        return $this->hasMany(ReturnStatusHistory::class);
    }

    /** @return HasMany<ReturnExchange> */
    public function exchanges(): HasMany
    {
        return $this->hasMany(ReturnExchange::class);
    }
}
