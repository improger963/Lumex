<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One studied TAB.am listing page from the supplied pages.csv evidence.
 *
 * Private staging read-model: `cards` is what the scan observed on that page, while
 * the section's own counter (when the site shows one) is compared against the sum
 * to expose coverage gaps such as the accessory-section shortfall. Never a catalog
 * source of truth.
 */
class TabamStagingPage extends Model
{
    protected $table = 'tabam_staging_pages';

    protected $fillable = ['section', 'url', 'cards'];

    protected function casts(): array
    {
        return [
            'cards' => 'integer',
        ];
    }
}
