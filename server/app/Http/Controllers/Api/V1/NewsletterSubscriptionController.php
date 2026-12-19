<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\AuditEvent;
use App\Events\EngagementEvent;
use App\Http\Controllers\Controller;
use App\Http\Resources\NewsletterSubscriberResource;
use App\Models\NewsletterSubscriber;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Newsletter opt-in (footer form + home below-fold form).
 *
 * POST /newsletter/subscriptions — public, rate-limited as a sensitive write.
 *
 * One row per address is the whole contract: a repeat opt-in refreshes the consent
 * locale and timestamp on the existing row instead of duplicating a person, and the
 * audit trail records that a re-subscription happened rather than pretending each
 * save is a fresh consent. Unsubscribing is not a feature the storefront has, so no
 * column or route pretends otherwise.
 */
final class NewsletterSubscriptionController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email:rfc', 'max:190'],
            'locale' => ['required', 'string', 'in:'.implode(',', (array) config('lumex.locales', ['hy', 'ru']))],
        ]);

        $email = mb_strtolower(trim($data['email']));
        $existing = NewsletterSubscriber::query()->where('email', $email)->first();

        $entry = $existing ?? new NewsletterSubscriber(['email' => $email]);
        $entry->locale = $data['locale'];
        $entry->subscribed_at = now();
        $entry->save();

        event(new EngagementEvent(
            audit: AuditEvent::NewsletterSubscribed,
            broadcastType: 'review.changed',
            entityIds: [$email],
            actor: $request->user(),
            targetType: 'newsletter',
            targetId: $email,
            changedFields: ['newsletter'],
            // The address is the entity, so it is not repeated in metadata; only the
            // consent facts that are not already on the row are.
            auditMeta: ['locale' => $entry->locale, 'resubscribed' => $existing !== null],
        ));

        return response()->json(NewsletterSubscriberResource::make($entry)->resolve($request), $existing !== null ? 200 : 201);
    }
}
