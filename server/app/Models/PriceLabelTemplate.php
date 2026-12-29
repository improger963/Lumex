<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Reusable physical price-label template (Visual Price Label Designer §12).
 *
 * The record owns only the *design*: millimetre geometry, canvas layout, the
 * ordered element definitions (with their styles and visibility conditions) and
 * print preferences. It never stores a resolved price — dynamic elements carry
 * field references that PriceLabelDataService re-binds to real products and the
 * authoritative PricingEngine at print time (§6). `layout`, `elements` and
 * `print_preferences` are validated as structured JSON by the Form Request, so
 * no arbitrary HTML/JS ever reaches a printed sticker (§12).
 */
class PriceLabelTemplate extends Model
{
    protected $table = 'price_label_templates';

    protected $fillable = [
        'name', 'width_mm', 'height_mm', 'orientation',
        'layout', 'elements', 'print_preferences', 'is_default',
        'schema_version', 'created_by', 'updated_by',
    ];

    protected function casts(): array
    {
        return [
            'layout' => 'array',
            'elements' => 'array',
            'print_preferences' => 'array',
            'width_mm' => 'integer',
            'height_mm' => 'integer',
            'is_default' => 'boolean',
            'schema_version' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @param  Builder<static>  $query  */
    public function scopeDefaultFirst(Builder $query): void
    {
        $query->orderByDesc('is_default')->orderBy('name');
    }

    /** @return BelongsTo<User> */
    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return BelongsTo<User> */
    public function updatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }
}
