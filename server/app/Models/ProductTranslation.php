<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Localized product name/description/SEO (V3 §07 / §28). */
class ProductTranslation extends Model
{
    protected $table = 'product_translations';

    protected $fillable = [
        'product_id', 'locale', 'name', 'description', 'seo_title', 'seo_description', 'seo_keywords',
    ];

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
