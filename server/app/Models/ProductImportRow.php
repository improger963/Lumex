<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One normalized source row of a product import (V3 §19).
 *
 * status ∈ pending | created | updated | skipped | failed. `errors` holds the
 * row-level validation report so a failed import is debuggable without
 * re-uploading. `product_id` links the created/updated product for auditing.
 */
class ProductImportRow extends Model
{
    protected $table = 'product_import_rows';

    protected $fillable = [
        'product_import_id', 'row_number', 'sku', 'payload', 'status', 'errors', 'product_id', 'variant_id',
        'source_ref', 'tab_code', 'parent_sku', 'review_state',
    ];

    protected function casts(): array
    {
        return [
            'payload' => 'array',
            'errors' => 'array',
            'row_number' => 'integer',
            'variant_id' => 'integer',
        ];
    }

    /** @return BelongsTo<ProductImport> */
    public function import(): BelongsTo
    {
        return $this->belongsTo(ProductImport::class, 'product_import_id');
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<ProductVariant> */
    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class);
    }
}
