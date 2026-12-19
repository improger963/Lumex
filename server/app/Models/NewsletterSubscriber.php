<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/**
 * Newsletter opt-in (footer form + home below-fold form).
 *
 * One row per email: re-subscribing refreshes the existing row's consent locale
 * and timestamp instead of creating a duplicate, so the list never grows a second
 * address for the same person and the opt-in evidence stays honest.
 */
class NewsletterSubscriber extends Model
{
    protected $table = 'newsletter_subscribers';

    protected $fillable = ['uuid', 'email', 'locale', 'subscribed_at'];

    protected function casts(): array
    {
        return ['subscribed_at' => 'datetime'];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
        });
    }
}
