<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\AuditEvent;
use App\Enums\OrderStatus;
use App\Events\EngagementEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\ProductReviewResource;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductReview;
use App\Models\User;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Storefront product reviews (real-backend parity tranche).
 *
 * GET  /catalog/products/{identifier}/reviews — approved rows only, newest first
 * POST /catalog/products/{identifier}/reviews — signed-in customers only
 *
 * Two rules carried over from the storefront contract and nothing else:
 *   - one review per customer per product, refused with the 409 REVIEW_EXISTS code
 *     the product page already translates into "you already reviewed this";
 *   - `verified_purchase` is derived from REAL orders at creation time and is never
 *     recomputed or editable afterwards, so the badge keeps describing the moment
 *     the review was written (mirrors how order pricing snapshots work).
 *
 * A new review is always `pending`: moderation is staff work, and the public list
 * filters on `approved` in SQL so nothing unmoderated can leak through a cache.
 */
final class ProductReviewController extends Controller
{
    public function __construct(private readonly CatalogQueryService $catalog) {}

    public function index(Request $request, string $identifier): JsonResponse
    {
        $product = $this->product($identifier);

        $rows = ProductReview::query()
            ->with('author:id,name')
            ->where('product_id', $product->id)
            ->where('status', 'approved')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'items' => $rows->map(fn (ProductReview $r) => ProductReviewResource::make($r)->resolve($request))->all(),
        ]);
    }

    public function store(Request $request, string $identifier): JsonResponse
    {
        $product = $this->product($identifier);

        /** @var User $author */
        $author = $request->user();

        $data = $request->validate([
            'rating' => ['required', 'integer', 'min:1', 'max:5'],
            'title' => ['nullable', 'string', 'max:150'],
            'comment' => ['required', 'string', 'max:2000'],
        ]);

        if (ProductReview::query()->where('product_id', $product->id)->where('user_id', $author->id)->exists()) {
            throw new ApiException(409, 'REVIEW_EXISTS', 'You already reviewed this product');
        }

        $review = ProductReview::query()->create([
            'product_id' => $product->id,
            'user_id' => $author->id,
            'rating' => (int) $data['rating'],
            'title' => trim((string) ($data['title'] ?? '')) ?: null,
            'comment' => trim($data['comment']),
            'status' => 'pending',
            'verified_purchase' => $this->hasPurchased($product, $author->id),
        ]);

        // Queue-only: a pending review names its author, so it never rides `public`.
        event(new EngagementEvent(
            audit: AuditEvent::ReviewSubmitted,
            broadcastType: 'review.changed',
            entityIds: [(string) $review->id],
            actor: $author,
            targetType: 'review',
            targetId: (string) $review->id,
            hint: ['productId' => (string) $product->id, 'status' => 'pending'],
            changedFields: ['reviews'],
            auditMeta: ['productId' => (string) $product->id, 'rating' => (int) $review->rating],
        ));

        $review->load('author:id,name');

        return response()->json(ProductReviewResource::make($review)->resolve($request), 201);
    }

    private function product(string $identifier): Product
    {
        $product = $this->catalog->resolveIdentifier($identifier);

        if ($product === null) {
            throw new ApiException(404, 'NOT_FOUND', 'Product not found');
        }

        return $product;
    }

    /**
     * The customer ordered this product and the order is not cancelled — the same
     * evidence the storefront's "verified" badge claimed. "Returned" is a delivery
     * dimension on the server, not an order status, so it cannot be filtered here
     * without inventing a rule the order model does not have.
     */
    private function hasPurchased(Product $product, int $userId): bool
    {
        return OrderItem::query()
            ->where('product_id', $product->id)
            ->whereIn(
                'order_id',
                Order::query()
                    ->where('user_id', $userId)
                    ->where('status', '!=', OrderStatus::Cancelled->value)
                    ->select('id'),
            )
            ->exists();
    }
}
