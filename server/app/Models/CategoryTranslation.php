<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Localized category text (V3 §05). One row per locale; name/description and
 * SEO fields are all translatable.
 *
 * @property string $locale
 * @property string $name
 * @property string|null $description
 */
class CategoryTranslation extends Model
{
    protected $table = 'category_translations';

    protected $fillable = [
        'category_id', 'locale', 'name', 'description', 'seo_title', 'seo_description', 'seo_keywords',
    ];

    /** @return BelongsTo<Category> */
    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }
}
