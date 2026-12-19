<?php

namespace App\Http\Resources;

use App\Models\ProductReview;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin ProductReview
 */
class ProductReviewResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var ProductReview $row */
        $row = $this->resource;

        return [
            'id' => (string) $row->id,
            'productId' => (string) $row->product_id,
            'userId' => (string) $row->user_id,
            // Resolved from the real account, never stored on the review, so a
            // renamed customer cannot leave a stale byline behind.
            'userName' => $row->relationLoaded('author')
                ? (string) ($row->author?->name ?? '')
                : '',
            'rating' => (int) $row->rating,
            'title' => $row->title,
            'comment' => (string) $row->comment,
            'verifiedPurchase' => (bool) $row->verified_purchase,
            'status' => $row->status,
            'createdAt' => optional($row->created_at)->toIso8601String(),
        ];
    }
}
