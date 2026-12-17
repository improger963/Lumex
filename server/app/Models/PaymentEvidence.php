<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Payment evidence (§09/§12): private bank transfer proofs, never public.
 * Evidence files are stored on a private disk (local by default); the path is
 * never exposed via the API. Uploaded by admin or customer (for bank transfer).
 * Notes carry context (reference number, amount, sender). Timestamp is immutable.
 */
class PaymentEvidence extends Model
{
    protected $table = 'payment_evidence';

    /** Append-only evidence records: no updated_at column exists (§14). */
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'payment_intent_id', 'uploaded_by_id', 'file_disk',
        'file_path', 'mime_type', 'notes', 'created_at',
    ];

    protected function casts(): array
    {
        return [
            'notes' => 'array',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $evidence): void {
            $evidence->uuid ??= (string) Str::uuid();
            $evidence->created_at ??= now();
        });
    }

    /** @return BelongsTo<PaymentIntent> */
    public function intent(): BelongsTo
    {
        return $this->belongsTo(PaymentIntent::class, 'payment_intent_id');
    }

    /** @return BelongsTo<User> */
    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by_id');
    }
}
