<?php

namespace App\Http\Resources;

use App\Models\Brand;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Brand projection matching the frontend `Brand` type. `name` is the
 * manufacturer proper noun (never localized); description is a LocalizedString.
 * Verified country/website are admin-gated (§06).
 *
 * @mixin Brand
 */
final class BrandResource extends JsonResource
{
    public function __construct(Brand $brand, private readonly bool $withMeta = false)
    {
        parent::__construct($brand);
    }

    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var Brand $b */
        $b = $this->resource;

        $payload = [
            'id' => (string) $b->id,
            'slug' => $b->slug,
            'name' => $b->name,
            'logo' => $b->logo,
            'description' => $b->localized('description'),
            'order' => $b->sort_order,
            'version' => $b->version,
        ];

        if ($this->withMeta) {
            $payload['country'] = $b->country;
            $payload['website'] = $b->website;
            $payload['isActive'] = $b->is_active;
            $payload['isPublished'] = $b->is_published;
            if (isset($b->products_count)) {
                $payload['productCount'] = (int) $b->products_count;
            }
        }

        return $payload;
    }
}
