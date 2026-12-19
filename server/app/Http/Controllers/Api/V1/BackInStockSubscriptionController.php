<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\AuditEvent;
use App\Events\EngagementEvent;
use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Resources\BackInStockSubscriptionResource;
use App\Models\BackInStockSubscription;
use App\Services\Catalog\CatalogQueryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * "Notify me when this is back in stock" (product page, out-of-stock state).
 *
 * POST /catalog/products/{identifier}/back-in-stock — public, throttled.
 *
 * One registration per (product, address) is what the unique index guarantees, so a
 * repeat request refreshes the contact and the account link instead of stacking
 * duplicates that would each be emailed. `notified_at` is only ever set by staff on
 * the moderation queue: nothing here claims a shopper was told anything (§6).
 */
final class BackInStockSubscriptionController extends Controller
{
    public function __construct(private readonly CatalogQueryService $catalog) {}

    public function store(Request $request, string $identifier): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email:rfc', 'max:190'],
            'phone' => ['nullable', 'string', 'max:32'],
        ]);

        // Same public identifier resolution the product page itself used to render,
        // so a slug, an SKU and a numeric id all keep meaning the same thing (§08).
        $product = $this->catalog->resolveIdentifier($identifier);

        if ($product === null) {
            throw new ApiException(404, 'NOT_FOUND', 'Product not found');
        }

        $email = mb_strtolower(trim($data['email']));

        /** @var BackInStockSubscription $entry */
        $entry = BackInStockSubscription::query()->updateOrCreate(
            ['product_id' => $product->id, 'email' => $email],
            ['phone' => trim((string) ($data['phone'] ?? '')) ?: null, 'user_id' => $request->user()?->id],
        );

        event(new EngagementEvent(
            audit: AuditEvent::BackInStockSubscribed,
            broadcastType: 'stock.changed',
            entityIds: [(string) $product->id],
            actor: $request->user(),
            targetType: 'back_in_stock',
            targetId: (string) $entry->id,
            changedFields: ['backInStock'],
            // Contact details stay out of the audit row; the queue row is the record.
            auditMeta: ['productId' => (string) $product->id, 'repeat' => $entry->wasRecentlyCreated === false],
        ));

        return response()->json(
            BackInStockSubscriptionResource::make($entry->load('product:id,sku,translations'))->resolve($request),
            $entry->wasRecentlyCreated ? 201 : 200,
        );
    }
}
