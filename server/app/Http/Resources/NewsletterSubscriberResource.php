<?php

namespace App\Http\Resources;

use App\Models\NewsletterSubscriber;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Newsletter opt-in projection.
 *
 * Mirrors NewsletterSubscription in client/src/services/types.ts, whose identity is
 * the address itself — the admin list keys rows on `email` and exports it as CSV.
 * `subscribedAt` is the consent timestamp, never the row's insert time, so a
 * re-subscription reads as the moment the shopper opted in again.
 *
 * @mixin NewsletterSubscriber
 */
class NewsletterSubscriberResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var NewsletterSubscriber $row */
        $row = $this->resource;

        return [
            'email' => $row->email,
            'locale' => $row->locale,
            'subscribedAt' => ($row->subscribed_at ?? $row->created_at)?->toIso8601String(),
        ];
    }
}
