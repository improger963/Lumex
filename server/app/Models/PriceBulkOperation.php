<?php

namespace App\Models;

use App\Enums\PriceBulkOperationMode;
use App\Enums\PriceBulkOperationStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Preview → confirm bulk price operation (Backend V5 §30).
 *
 * Confirmation applies exactly the previewed item set; anything whose price
 * moved since preview is skipped and reported, never silently re-based.
 * `idempotency_key` makes confirm/job replays safe, and applied rows land in
 * price_history through the same action layer as single edits — there is no
 * second, un-audited write path.
 */
class PriceBulkOperation extends Model
{
    protected $table = 'price_bulk_operations';

    protected $fillable = [
        'reference', 'mode', 'scope_type', 'scope_id', 'price_list_id',
        'operand_value', 'currency', 'status',
        'preview_count', 'applied_count', 'skipped_count', 'failed_count',
        'summary', 'idempotency_key', 'notes', 'created_by',
        'previewed_at', 'confirmed_at', 'finished_at',
    ];

    protected $hidden = ['notes', 'created_by'];

    protected function casts(): array
    {
        return [
            'mode' => PriceBulkOperationMode::class,
            'status' => PriceBulkOperationStatus::class,
            'scope_id' => 'integer',
            'operand_value' => 'decimal:3',
            'preview_count' => 'integer',
            'applied_count' => 'integer',
            'skipped_count' => 'integer',
            'failed_count' => 'integer',
            'summary' => 'array',
            'previewed_at' => 'datetime',
            'confirmed_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<PriceList> */
    public function priceList(): BelongsTo
    {
        return $this->belongsTo(PriceList::class);
    }

    /** @return BelongsTo<User> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return HasMany<PriceBulkOperationItem> */
    public function items(): HasMany
    {
        return $this->hasMany(PriceBulkOperationItem::class);
    }
}
