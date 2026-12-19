<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Enums\AuditEvent;
use App\Events\EngagementEvent;
use App\Http\Controllers\Controller;
use App\Http\Resources\BackInStockSubscriptionResource;
use App\Http\Resources\CallbackRequestResource;
use App\Http\Resources\NewsletterSubscriberResource;
use App\Http\Resources\ProductReviewResource;
use App\Models\BackInStockSubscription;
use App\Models\CallbackRequest;
use App\Models\NewsletterSubscriber;
use App\Models\ProductReview;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Moderation queues (real-backend parity tranche).
 *
 * GET   /admin/moderation/reviews              every status, newest first
 * PATCH /admin/moderation/reviews/{id}         pending → approved | hidden | pending
 * GET   /admin/moderation/callbacks            "call me back" requests
 * POST  /admin/moderation/callbacks/{id}/handle  close one, stamping the handler
 * GET   /admin/moderation/back-in-stock        waitlist registrations
 * POST  /admin/moderation/back-in-stock/{id}/notified  record that we told them
 * GET   /admin/moderation/newsletter           consented addresses, newest first
 *
 * One capability (`moderation`) gates all seven, because the queue is a single
 * operational surface: it is the same person reading a phone number and approving a
 * review. Writes stamp WHO and WHEN on the domain row itself, so the queue's own
 * history never depends on the audit log being readable.
 *
 * Approving or hiding a review changes what the storefront's rating chip shows, so the
 * cached product/search families are busted and the change is announced on both the
 * open `public` channel (shoppers) and the private `admin` one (the queue). Two
 * dispatches are deliberate — one envelope cannot reach both channels — and only the
 * audit-bearing half carries `$audit`, so a mutation still trails exactly one row.
 */
final class AdminModerationController extends Controller
{
    public function __construct(private readonly CatalogCache $catalog) {}

    public function reviews(Request $request): JsonResponse
    {
        $rows = ProductReview::query()
            ->with(['author:id,name', 'product:id,sku'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'items' => $rows->map(fn (ProductReview $r) => ProductReviewResource::make($r)->resolve($request))->all(),
        ]);
    }

    public function moderateReview(Request $request, ProductReview $review): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $data = $request->validate([
            'status' => ['required', 'string', 'in:'.implode(',', ProductReview::STATUSES)],
        ]);

        $previous = (string) $review->status;
        $status = (string) $data['status'];

        $review->forceFill([
            'status' => $status,
            'moderated_by' => $actor->id,
            'moderated_at' => now(),
        ])->save();

        // Approved rows are the only ones Product::withReviewStats() counts, so any
        // transition can move a rating chip on a cached card.
        $this->catalog->forgetFamily('product');
        $this->catalog->forgetFamily('search');

        event(new EngagementEvent(
            audit: AuditEvent::ReviewModerated,
            broadcastType: 'review.changed',
            entityIds: [(string) $review->id],
            actor: $actor,
            targetType: 'review',
            targetId: (string) $review->id,
            hint: ['productId' => (string) $review->product_id, 'status' => $status],
            changedFields: ['reviews'],
            adminOnly: false,
            auditMeta: [
                'productId' => (string) $review->product_id,
                'before' => ['status' => $previous],
                'after' => ['status' => $status],
            ],
        ));

        // The queue itself is admin-only traffic; it also refreshes the moderation
        // surfaces, which is what `moderationChanged` covers on the client.
        event(new EngagementEvent(
            audit: null,
            broadcastType: 'review.changed',
            entityIds: [(string) $review->id],
            actor: $actor,
            hint: ['productId' => (string) $review->product_id, 'status' => $status],
            changedFields: ['reviews'],
            adminOnly: true,
        ));

        $review->load(['author:id,name', 'product:id,sku']);

        return response()->json(ProductReviewResource::make($review)->resolve($request));
    }

    public function callbacks(Request $request): JsonResponse
    {
        $rows = CallbackRequest::query()
            ->with(['handler:id,name', 'customer:id,name'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'items' => $rows->map(fn (CallbackRequest $c) => CallbackRequestResource::make($c)->resolve($request))->all(),
        ]);
    }

    public function handleCallback(Request $request, CallbackRequest $callback): JsonResponse
    {
        /** @var User $actor */
        $actor = $request->user();

        $previous = (string) $callback->status;

        $callback->forceFill([
            'status' => 'handled',
            'handled_by' => $actor->id,
            'handled_at' => now(),
        ])->save();

        event(new EngagementEvent(
            audit: AuditEvent::CallbackHandled,
            broadcastType: 'review.changed',
            entityIds: [(string) $callback->id],
            actor: $actor,
            targetType: 'callback',
            targetId: (string) $callback->id,
            hint: ['status' => 'handled'],
            changedFields: ['callback'],
            auditMeta: [
                'before' => ['status' => $previous],
                'after' => ['status' => 'handled'],
                // `handledBy` names a staff member, which is already the audit row's
                // actor — repeating it in metadata would only widen the surface.
            ],
        ));

        $callback->load(['handler:id,name', 'customer:id,name']);

        return response()->json(CallbackRequestResource::make($callback)->resolve($request));
    }

    public function backInStock(Request $request): JsonResponse
    {
        $rows = BackInStockSubscription::query()
            ->with('product:id,sku,translations')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'items' => $rows->map(fn (BackInStockSubscription $s) => BackInStockSubscriptionResource::make($s)->resolve($request))->all(),
        ]);
    }

    /**
     * Records that the waitlist entry was told. It is a bookkeeping stamp, not a
     * delivery claim: this endpoint does not send anything, so no notification is
     * queued and no message is pretended to exist (§6 — never fabricate).
     */
    public function markBackInStockNotified(
        Request $request,
        BackInStockSubscription $subscription,
    ): JsonResponse {
        /** @var User $actor */
        $actor = $request->user();

        $already = $subscription->notified_at !== null;

        if (! $already) {
            $subscription->forceFill(['notified_at' => now()])->save();
        }

        event(new EngagementEvent(
            audit: $already ? null : AuditEvent::BackInStockNotified,
            broadcastType: 'stock.changed',
            entityIds: [(string) $subscription->product_id],
            actor: $actor,
            targetType: 'back_in_stock',
            targetId: (string) $subscription->id,
            changedFields: ['backInStock'],
            auditMeta: $already ? [] : ['productId' => (string) $subscription->product_id],
        ));

        $subscription->load('product:id,sku,translations');

        return response()->json(BackInStockSubscriptionResource::make($subscription)->resolve($request));
    }

    public function newsletter(Request $request): JsonResponse
    {
        $rows = NewsletterSubscriber::query()
            ->orderByDesc('subscribed_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'items' => $rows->map(fn (NewsletterSubscriber $n) => NewsletterSubscriberResource::make($n)->resolve($request))->all(),
        ]);
    }
}
