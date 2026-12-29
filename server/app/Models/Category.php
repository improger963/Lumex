<?php

namespace App\Models;

use App\Models\Concerns\HasTranslations;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;

/**
 * Catalog category (V3 §05).
 *
 * Hierarchical via parent_id; all text lives in CategoryTranslation. The
 * `MAX_DEPTH` rule and circular-parent guard are enforced in the Actions, not
 * here. Public catalog queries use the `published()` scope which hides
 * unpublished/inactive/archived branches (§05).
 */
class Category extends Model
{
    use HasFactory, HasTranslations, SoftDeletes;

    public const MAX_DEPTH = 4;

    protected $fillable = [
        'parent_id', 'slug', 'image', 'depth', 'sort_order', 'is_active', 'is_published', 'archived_at',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'is_published' => 'boolean',
            'published_at' => 'datetime',
            'archived_at' => 'datetime',
            'deleted_at' => 'datetime',
            'depth' => 'integer',
            'sort_order' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @return BelongsToMany<CategoryTranslation> */
    public function translations(): HasMany
    {
        return $this->hasMany(CategoryTranslation::class, 'category_id');
    }

    /** @return BelongsTo<Category> */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /** @return HasMany<Category> */
    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id')->orderBy('sort_order');
    }

    /** @return HasMany<Product> */
    public function products(): HasMany
    {
        return $this->hasMany(Product::class, 'category_id');
    }

    /** @return BelongsToMany<AttributeDefinition> */
    public function attributes(): BelongsToMany
    {
        return $this->belongsToMany(AttributeDefinition::class, 'category_attribute')
            ->withPivot(['is_required', 'is_filterable', 'sort_order'])
            ->orderBy('category_attribute.sort_order');
    }

    /** @param  Builder<static>  $query */
    public function scopePublished(Builder $query): void
    {
        $query->where('is_published', true)->where('is_active', true)->whereNull('archived_at');
    }

    /**
     * Self + every descendant id for one or more category roots (§05).
     *
     * This is the platform's single definition of "this category": a category
     * selection always means its whole branch. The storefront catalog, the admin
     * directory and the promotion engine scope through it so they can never
     * disagree about which products a category (or an excluded category) covers.
     *
     * Iterative rather than a recursive CTE to stay portable between MySQL 8.4
     * and the SQLite test harness, and bounded by lumex.catalog.max_depth so a
     * malformed tree cannot loop forever.
     *
     * @param  iterable<int|string>  $rootIds
     * @return list<int>
     */
    public static function subtreeIds(iterable $rootIds): array
    {
        $ids = [];
        $frontier = [];

        foreach ($rootIds as $rootId) {
            $rootId = (int) $rootId;
            if ($rootId <= 0 || in_array($rootId, $frontier, true)) {
                continue;
            }
            $ids[] = $rootId;
            $frontier[] = $rootId;
        }

        $guard = 0;

        while ($frontier !== [] && $guard++ < (int) config('lumex.catalog.max_depth', 4) + 2) {
            $children = DB::table('categories')->whereIn('parent_id', $frontier)->pluck('id')->all();
            $children = array_values(array_diff(array_map('intval', $children), $ids));

            if ($children === []) {
                break;
            }

            $ids = array_merge($ids, $children);
            $frontier = $children;
        }

        return $ids;
    }
}
