<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Support\Str;

/**
 * Reusable customer tag (V8.3 §3). System tags cannot be renamed or deleted.
 */
class CustomerTag extends Model
{
    public const KINDS = ['segment', 'preference', 'custom'];

    protected $table = 'customer_tags';

    protected $fillable = [
        'uuid', 'name', 'slug', 'color', 'kind', 'is_system', 'version',
    ];

    protected function casts(): array
    {
        return [
            'is_system' => 'boolean',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $row): void {
            $row->uuid ??= (string) Str::uuid();
            $row->slug ??= Str::slug($row->name);
        });
    }

    /** @return BelongsToMany<User> */
    public function customers(): BelongsToMany
    {
        // The pivot carries the domain's own audit columns (`assigned_by`,
        // `assigned_at`) and has no created_at/updated_at, so it must not
        // declare withTimestamps(): the extra columns made every assignment
        // die with "Unknown column 'created_at'".
        return $this->belongsToMany(User::class, 'customer_tag_user', 'customer_tag_id', 'user_id')
            ->withPivot(['assigned_by', 'assigned_at']);
    }
}
