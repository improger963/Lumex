<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Product media row (V3 §12).
 *
 * Stores only the resolved disk + generated path + metadata; the bytes live in
 * the Laravel Filesystem (public/local now, S3-ready later). `alt` is a
 * localized JSON object. Deletion is reference-aware — the Action only removes
 * the underlying file once no other row points at the same path.
 */
class ProductImage extends Model
{
    protected $table = 'product_images';

    protected $fillable = [
        'product_id', 'variant_id', 'disk', 'path', 'type', 'alt',
        'width', 'height', 'bytes', 'mime', 'sort_order', 'source_url',
    ];

    protected function casts(): array
    {
        return [
            'alt' => 'array',
            'width' => 'integer',
            'height' => 'integer',
            'bytes' => 'integer',
            'sort_order' => 'integer',
        ];
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<ProductVariant> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class, 'variant_id');
    }
}
