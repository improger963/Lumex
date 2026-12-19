<?php

namespace App\Services\Communication;

use App\Enums\InAppNotificationType;
use App\Enums\NotificationTemplateKey;
use App\Models\Order;
use App\Models\OrderAddress;
use App\Support\Phone;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use JsonException;

/**
 * Everything a customer gets when their order moves (V9 §3).
 *
 * A port of the storefront's order-notification outbox flow: one outbox enqueue
 * (email + SMS, each still gated by that customer's preferences) plus one bell
 * entry. Keeping them in one method is what makes them consistent — an order
 * event informs the customer through both paths or through neither.
 *
 * The bell wording comes from `data/notification_bell_copy.json`, committed
 * alongside the templates. It is read, not retyped: hand-copying Armenian
 * titles is how a bell entry ends up saying nothing.
 *
 * The bell entry is keyed on the identities the customer actually holds: a signed-in
 * order claims by user id, a guest order by the visitor identity the browser is
 * bound to (audit F08 — the GuestAccess cookie issued at placement). The typed
 * email is still delivered through the outbox, but it is no longer a bell read
 * credential: claiming an address in a request is not proof of owning it.
 */
final class OrderNotifications
{
    /** @var array{title: array<string, array{hy: string, ru: string}>, body: array<string, array{hy: string, ru: string}>}|null */
    private ?array $copy = null;

    private bool $copyRead = false;

    public function __construct(
        private readonly Outbox $outbox,
        private readonly NotificationCenter $notifications,
    ) {}

    /**
     * @param  array{locale?: string|null, includeInApp?: bool, extraVars?: array<string, mixed>}  $options
     */
    public function forOrder(Order $order, NotificationTemplateKey $key, array $options = []): void
    {
        $contact = $this->contact($order);
        $locale = $this->locale($order, $options['locale'] ?? null);
        $orderId = (string) $order->id;
        $trackingUrl = self::origin().'/track-order?orderId='.rawurlencode($orderId);
        $extraVars = (array) ($options['extraVars'] ?? []);

        $this->outbox->enqueue($key, array_merge([
            'customerName' => $contact['name'],
            'orderId' => $orderId,
            'total' => (int) $order->total_minor,
            'orderStatus' => $order->status->value,
            'trackingUrl' => $trackingUrl,
        ], $extraVars), [
            'locale' => $locale,
            'userId' => $order->user_id,
            'email' => $contact['email'],
            'phone' => $contact['phone'],
            'relatedEntityType' => 'order',
            'relatedEntityId' => $orderId,
        ]);

        if (($options['includeInApp'] ?? true) !== true) {
            return;
        }

        // Without a claimable identity the entry would be a row in a table nobody
        // can read. A guest order's bell entry rides the visitor identity bound to
        // the placing browser (audit F08), not the typed email; the typed email
        // still leaves through the outbox above.
        $bellUserId = $order->user_id;
        $bellEmail = $order->user_id === null ? null : $contact['email'];
        $bellVisitorId = $order->user_id === null ? $order->visitor_id : null;

        if ($bellUserId === null && $bellEmail === null && $bellVisitorId === null) {
            return;
        }

        $pair = $this->bell($key, $orderId, trim((string) ($extraVars['promisedRange'] ?? '')));

        if ($pair === null) {
            return;
        }

        $isPayment = $key === NotificationTemplateKey::PaymentReceived || $key === NotificationTemplateKey::PaymentRefunded;

        $this->notifications->push(
            $isPayment ? InAppNotificationType::PaymentStatus : InAppNotificationType::OrderStatus,
            title: $pair['title'],
            body: $pair['body'],
            options: [
                'userId' => $bellUserId,
                'email' => $bellEmail,
                'visitorId' => $bellVisitorId,
                'linkUrl' => $order->user_id !== null
                    ? '/account/orders/'.$orderId
                    : '/track-order?orderId='.rawurlencode($orderId),
                'relatedEntityId' => $orderId,
                'relatedEntityType' => 'order',
            ],
        );
    }

    /**
     * Who to reach: the frozen shipping address is what the customer typed for this
     * delivery; the account is the fallback when no shipping contact was captured
     * (pickup orders). `customerName` degrades to the email local part — the same
     * choice `processBackInStockRestock()` makes for a subscriber with no name — rather
     * than inventing a translated salutation here.
     *
     * @return array{name: string, email: string|null, phone: string|null}
     */
    private function contact(Order $order): array
    {
        $addresses = $order->addresses()->get();

        /** @var OrderAddress|null $address */
        $address = $addresses->first(fn (OrderAddress $row): bool => $row->kind === 'shipping')
            ?? $addresses->first();

        $user = $order->user_id !== null ? $order->user()->first() : null;

        $name = trim((string) ($address?->recipient_name ?? ''));
        $email = mb_strtolower(trim((string) ($address?->email ?? $user?->email ?? '')));

        if ($name === '' && $email !== '') {
            $name = (string) Str::before($email, '@');
        }

        if ($name === '') {
            $name = trim((string) ($user?->name ?? ''));
        }

        $phone = trim((string) ($address?->phone ?? $user?->getAttribute('phone') ?? ''));

        return [
            'name' => $name,
            'email' => $email !== '' ? $email : null,
            'phone' => Phone::key($phone) !== null ? $phone : null,
        ];
    }

    /**
     * Locale for this recipient: an explicit caller's choice, then the account's
     * preferred language, then the language the request was served in. A guest order has
     * no locale of its own, which is why placement passes one from the storefront.
     */
    private function locale(Order $order, mixed $preferred): string
    {
        $supported = (array) config('lumex.locales', ['hy', 'ru']);
        $candidate = is_string($preferred) && $preferred !== '' ? $preferred : '';

        if ($candidate === '' && $order->user_id !== null) {
            $candidate = (string) $order->user()->first()?->getAttribute('locale');
        }

        if ($candidate === '') {
            $candidate = app()->getLocale();
        }

        return in_array($candidate, $supported, true)
            ? $candidate
            : (string) config('lumex.default_locale', $supported[0] ?? 'hy');
    }

    /**
     * @return array{title: array{hy: string, ru: string}, body: array{hy: string, ru: string}}|null
     */
    private function bell(NotificationTemplateKey $key, string $orderId, string $range): ?array
    {
        $copy = $this->copy();

        if ($copy === null) {
            // Loud in the log, invisible to the customer: they still get the email, and
            // an order placement must not fail because copy is unavailable.
            Log::warning('notification_bell_copy.json is unavailable — skipped an in-app order notification.');

            return null;
        }

        $titleKey = match ($key) {
            NotificationTemplateKey::PaymentReceived, NotificationTemplateKey::PaymentRefunded => 'payment',
            NotificationTemplateKey::OrderDeliveryUpdated => 'delivery',
            default => 'status',
        };

        $bodyKey = match ($key) {
            NotificationTemplateKey::PaymentReceived => 'payment_received',
            NotificationTemplateKey::PaymentRefunded => 'payment_refunded',
            NotificationTemplateKey::OrderDeliveryUpdated => 'delivery',
            default => 'status',
        };

        $replace = static fn (string $text): string => str_replace(['{orderId}', '{range}'], [$orderId, $range], $text);

        return [
            'title' => [
                'hy' => $replace($copy['title'][$titleKey]['hy'] ?? ''),
                'ru' => $replace($copy['title'][$titleKey]['ru'] ?? ''),
            ],
            'body' => [
                'hy' => $replace($copy['body'][$bodyKey]['hy'] ?? ''),
                'ru' => $replace($copy['body'][$bodyKey]['ru'] ?? ''),
            ],
        ];
    }

    /** @return array{title: array<string, array{hy: string, ru: string}>, body: array<string, array{hy: string, ru: string}>}|null */
    private function copy(): ?array
    {
        if ($this->copyRead) {
            return $this->copy;
        }

        $this->copyRead = true;
        $source = database_path('seeders/data/notification_bell_copy.json');

        if (! is_file($source)) {
            return $this->copy = null;
        }

        try {
            /** @var array<string, mixed> $payload */
            $payload = json_decode((string) file_get_contents($source), true, 64, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return $this->copy = null;
        }

        if (! is_array($payload['title'] ?? null) || ! is_array($payload['body'] ?? null)) {
            return $this->copy = null;
        }

        /** @var array{title: array<string, array{hy: string, ru: string}>, body: array<string, array{hy: string, ru: string}>} $payload */
        return $this->copy = ['title' => $payload['title'], 'body' => $payload['body']];
    }

    private static function origin(): string
    {
        return rtrim((string) config('lumex.frontend_url', 'https://lumex.am'), '/');
    }
}
