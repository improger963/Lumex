<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Localized brand marketing copy (V3 §06). */
class BrandTranslation extends Model
{
    protected $table = 'brand_translations';

    protected $fillable = [
        'brand_id', 'locale', 'description', 'seo_title', 'seo_description', 'seo_keywords',
    ];

    /** @return BelongsTo<Brand> */
    public function brand(): BelongsTo
    {
        return $this->belongsTo(Brand::class);
    }
}
