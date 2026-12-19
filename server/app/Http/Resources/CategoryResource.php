<?php

namespace App\Http\Resources;

use App\Models\Category;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Category projection matching the frontend `Category` type
 * (client/src/services/types.ts): localized name/description, camelCase keys,
 * string id, parentId. `productCount` is only present when the query loaded it.
 *
 * @mixin Category
 */
final class CategoryResource extends JsonResource
{
    public function __construct(Category $category, private readonly bool $withMeta = false)
    {
        parent::__construct($category);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Category $c */
        $c = $this->resource;

        $payload = [
            'id' => (string) $c->id,
            'slug' => $c->slug,
            'name' => $c->localized('name'),
            'description' => $c->localized('description'),
            'parentId' => $c->parent_id !== null ? (string) $c->parent_id : null,
            'image' => $c->image,
            'order' => $c->sort_order,
            'version' => $c->version,
        ];

        if ($this->withMeta) {
            $payload['isActive'] = $c->is_active;
            $payload['isPublished'] = $c->is_published;
            // BUG-001: archived categories keep reserving their UNIQUE slug, so the
            // admin tree has to be able to show and restore them.
            $payload['isTrashed'] = $c->deleted_at !== null;
            $payload['deletedAt'] = $c->deleted_at?->toIso8601String();
            $payload['depth'] = $c->depth;
            $payload['seo'] = [
                'title' => $c->localized('seo_title'),
                'description' => $c->localized('seo_description'),
                'keywords' => $c->localized('seo_keywords'),
            ];
            if (isset($c->products_count)) {
                $payload['productCount'] = (int) $c->products_count;
            }
        }

        return $payload;
    }
}
