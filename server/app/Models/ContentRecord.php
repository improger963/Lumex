<?php

namespace App\Models;

use App\Enums\ContentKind;
use App\Enums\ContentStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * One authored CMS record (V9 §1).
 *
 * Identity is the stable `key` (`home`, `faq`, `page:about`), not the id: the
 * frontend addresses records by key everywhere, and a page rename must not create
 * a new record. `data` is the authored document, projected unchanged to the
 * client — the server never rewrites copy, fills in a translation or drops a
 * field it does not understand, because authored content is authoritative
 * (DATABASE_CONVENTIONS §10).
 *
 * `history` is the bounded version trail (newest first) that a revert replays as
 * a NEW version, so no snapshot is ever destroyed. The cap is enforced in
 * ContentEngine, which is the only place a version is committed.
 */
class ContentRecord extends Model
{
    /** Retained snapshots per record — mirrors MAX_CONTENT_VERSIONS. */
    public const MAX_VERSIONS = 20;

    protected $table = 'content_records';

    protected $fillable = [
        'uuid', 'key', 'kind', 'status', 'slug',
        'publish_at', 'unpublish_at', 'data', 'history', 'version',
        'updated_by', 'updated_by_id',
    ];

    protected function casts(): array
    {
        return [
            'kind' => ContentKind::class,
            'status' => ContentStatus::class,
            'data' => 'array',
            'history' => 'array',
            'publish_at' => 'datetime',
            'unpublish_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $record): void {
            $record->uuid ??= (string) Str::uuid();
        });
    }

    /**
     * Rows a visitor may currently see. Deliberately NOT a global scope: the
     * admin console must read drafts and expired campaigns, and an editor's
     * list that silently hid unpublished work would look like data loss.
     *
     * @param  Builder<self>  $query
     */
    public function scopeEffective(Builder $query, ?Carbon $now = null): void
    {
        $now ??= Carbon::now();

        $query->where('status', '!=', ContentStatus::Draft->value)
            ->where(function (Builder $q) use ($now): void {
                $q->whereNull('publish_at')->orWhere('publish_at', '<=', $now);
            })
            ->where(function (Builder $q) use ($now): void {
                $q->whereNull('unpublish_at')->orWhere('unpublish_at', '>', $now);
            });
    }

    public function isVisibleAt(?Carbon $now = null): bool
    {
        return $this->status->isEffective($this->publish_at, $this->unpublish_at, $now);
    }

    /** @param  Builder<self>  $query */
    public function scopeKind(Builder $query, ContentKind $kind): void
    {
        $query->where('kind', $kind->value);
    }

    /** Route-model binding by authoring key, which is what every screen holds. */
    public function resolveRouteBinding($value, $field = null): ?self
    {
        return $this->newQuery()->where('key', $value)->first()
            ?? $this->newQuery()->where('uuid', $value)->first();
    }
}
