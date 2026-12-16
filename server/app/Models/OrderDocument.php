<?php

namespace App\Models;

use App\Enums\OrderDocumentKind;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/** Generated order document stored in private disk (§34). Never a fiscal invoice in V6. */
class OrderDocument extends Model
{
    protected $table = 'order_documents';

    protected $fillable = [
        'uuid', 'order_id', 'kind', 'disk', 'storage_path', 'file_name', 'mime_type',
        'size_bytes', 'checksum', 'visibility', 'fiscal_invoice', 'generated_by', 'generated_at',
    ];

    protected $hidden = ['storage_path', 'disk'];

    protected function casts(): array
    {
        return [
            'kind' => OrderDocumentKind::class,
            'fiscal_invoice' => 'boolean',
            'size_bytes' => 'integer',
            'generated_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $d): void {
            $d->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<Order> */
    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
