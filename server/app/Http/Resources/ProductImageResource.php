<?php

namespace App\Http\Resources;

use App\Models\ProductImage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Product image projection (§12). Resolves a public URL from the storage disk
 * and exposes localized alt text. Private storage paths are never leaked — only
 * the public disk produces a URL here.
 *
 * @mixin ProductImage
 */
final class ProductImageResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ProductImage $i */
        $i = $this->resource;

        $url = $i->disk === 'public'
            ? (string) url('/storage/'.$i->path)
            : null;

        $alt = (array) ($i->alt ?? []);

        return [
            'id' => (string) $i->id,
            'url' => $url,
            'type' => $i->type,
            'alt' => ['hy' => (string) ($alt['hy'] ?? ''), 'ru' => (string) ($alt['ru'] ?? '')],
            'variantId' => $i->variant_id !== null ? (string) $i->variant_id : null,
            'width' => $i->width,
            'height' => $i->height,
            'order' => $i->sort_order,
        ];
    }
}
