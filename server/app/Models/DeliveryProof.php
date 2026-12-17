<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Delivery proof (§30): private documents (signatures, photos), never public.
 * Proof files are stored on a private disk; paths are never exposed via the API.
 * Uploaded by admin at delivery confirmation. Notes carry context (recipient name,
 * condition). Timestamp is immutable.
 */
class DeliveryProof extends Model
{
    protected $table = 'delivery_proofs';

    /** Append-only proof records: no updated_at column exists. */
    public $timestamps = false;

    protected $fillable = [
        'uuid', 'shipment_id', 'uploaded_by_id', 'file_disk',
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
        static::creating(function (self $proof): void {
            $proof->uuid ??= (string) Str::uuid();
            $proof->created_at ??= now();
        });
    }

    /** @return BelongsTo<Shipment> */
    public function shipment(): BelongsTo
    {
        return $this->belongsTo(Shipment::class);
    }

    /** @return BelongsTo<User> */
    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by_id');
    }
}
