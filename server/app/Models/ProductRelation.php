<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Directed product relationship (V3 §13).
 *
 * relation_type ∈ related | accessory | compatible | replacement |
 * complementary | required_component. Only rows with `is_verified = true` may
 * be surfaced to shoppers as technically compatible (§13); compatibility is
 * never inferred from category similarity. Self-references and duplicate
 * (source, target, type) edges are refused in the Action + DB unique index.
 */
class ProductRelation extends Model
{
    protected $table = 'product_relations';

    public const TYPES = [
        'related', 'accessory', 'compatible', 'replacement', 'complementary', 'required_component',
    ];

    protected $fillable = [
        'source_product_id', 'target_product_id', 'relation_type',
        'is_directional', 'is_verified', 'is_active', 'priority', 'compatibility_notes', 'verification_source',
    ];

    protected function casts(): array
    {
        return [
            'is_directional' => 'boolean',
            'is_verified' => 'boolean',
            'is_active' => 'boolean',
            'priority' => 'integer',
            'compatibility_notes' => 'array',
        ];
    }

    /** @return BelongsTo<Product> */
    public function source(): BelongsTo
    {
        return $this->belongsTo(Product::class, 'source_product_id');
    }

    /** @return BelongsTo<Product> */
    public function target(): BelongsTo
    {
        return $this->belongsTo(Product::class, 'target_product_id');
    }
}
