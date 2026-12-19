<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\AuditEvent;
use App\Enums\InAppNotificationType;
use App\Enums\NotificationEventGroup;
use App\Enums\NotificationTemplateKey;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Enums\Permission as Capability;
use App\Events\OrderEvent;
use App\Http\Resources\OutboxMessageResource;
use App\Jobs\DeliverOutboxMessage;
use App\Models\AuditLog;
use App\Models\InAppNotification;
use App\Models\NotificationPreference;
use App\Models\NotificationTemplate;
use App\Models\Order;
use App\Models\OutboxMessage;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Communication\GuestAccess;
use App\Services\Communication\NotificationCenter;
use App\Services\Communication\Outbox;
use App\Services\Communication\Templates;
use Database\Seeders\NotificationTemplatesSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use JsonException;
use RuntimeException;
use Tests\TestCase;

/**
 * Contract coverage for Backend V9 §3 (notifications, preferences, outbox).
 *
 * The surface these tests exist for is trust: the admin outbox is the document an
 * operator and a compliance reviewer read, and the bell is the only thing a customer
 * checks when they think their order "disappeared". So every test here asks the same
 * question in a different place — does the recorded outcome match what a transport
 * actually did? A row that reports `sent` without a transport accepting it, a bell
 * entry that leaks another customer's bucket, or a parked failure that lost the
 * transport's own words would each make the feature lie.
 *
 * Delivery is driven through {@see Outbox::deliver()} — the same public entry point the
 * queue job and the scheduled sweep use — rather than by letting a job run, so an
 * assertion is about what the outbox did and not about which queue driver happened to
 * pick the row up. {@see Queue::fake()} keeps the after-commit hand-off out of the way;
 * un-faked, the sync queue delivers inline and the enqueue assertions below would be
 * checking a transport instead of a queue.
 *
 * No Armenian literal is typed in this file. Bilingual copy is read from the same JSON
 * the seeder and Templates read, so an assertion cannot pass on a mistranscription.
 */
final class NotificationContractTest extends TestCase
{
    use RefreshDatabase;

    private const CUSTOMER_EMAIL = 'ani@example.com';

    private const CUSTOMER_PHONE = '+374 99 12 34 56';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);

        // Email is on, SMS off — the shipped default, and the reason an SMS preference
        // alone cannot manufacture a delivery.
        config([
            'lumex.frontend_url' => 'https://lumex.test',
            'lumex.communication.outbox.email_enabled' => true,
            'lumex.communication.outbox.sms_enabled' => false,
            'lumex.communication.outbox.mail_from' => 'noreply@lumex.test',
            'lumex.communication.outbox.mail_from_name' => 'Lumex',
        ]);
    }

    /* ------------------------------------------------------------ fixtures */

    /**
     * @param  list<string>  $permissions
     */
    private function staff(string $name, array $permissions, ?string $roleName = null): User
    {
        $role = $roleName !== null
            ? Role::query()->where('name', $roleName)->firstOrFail()
            : Role::query()->create([
                'name' => $name,
                'label' => ucfirst($name),
                'description' => 'Test role',
            ]);

        if ($roleName === null) {
            $role->permissions()->sync(
                Permission::query()->whereIn('name', $permissions)->pluck('id')->all()
            );
        }

        $user = User::query()->create([
            'name' => $name,
            'email' => $name.':'.uniqid().'@lumex.test',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ])->refresh();

        $user->roles()->attach($role->id);

        return $user->refresh();
    }

    private function admin(): User
    {
        return $this->staff('admin-'.substr(uniqid(), -4), [], 'admin');
    }

    /**
     * A customer account. Ownership is only provable with two of them, so the identity is
     * a parameter: the defaults are the customer the enqueue tests use, and a test that
     * needs a stranger passes its own email and phone rather than colliding on the unique
     * index.
     */
    private function customer(string $email = self::CUSTOMER_EMAIL, string $phone = self::CUSTOMER_PHONE): User
    {
        $user = User::query()->create([
            'name' => 'Ani Hakobyan',
            'email' => $email,
            'phone' => $phone,
            'locale' => 'hy',
            'password' => 'Passw0rd!xyz',
            'status' => AccountStatus::Active,
            'email_verified_at' => now(),
        ]);

        return $user->refresh();
    }

    /**
     * @param  array{user?: User|null, email?: string|null, phone?: string|null, status?: OrderStatus, visitor_id?: string|null}  $attributes
     */
    private function order(array $attributes = []): Order
    {
        $user = $attributes['user'] ?? null;
        $email = $attributes['email'] ?? self::CUSTOMER_EMAIL;
        $phone = $attributes['phone'] ?? self::CUSTOMER_PHONE;

        /** @var Order $order */
        $order = Order::query()->create([
            'order_number' => 'ORD-'.strtoupper(substr(uniqid(), -6)),
            'user_id' => $user?->id,
            'visitor_id' => $attributes['visitor_id'] ?? null,
            'status' => $attributes['status'] ?? OrderStatus::Processing,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => OrderDeliveryStatus::None,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => 125_000,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => 125_000,
            'placed_at' => now(),
        ]);

        $order->addresses()->create([
            'kind' => 'shipping',
            'recipient_name' => 'Ani Hakobyan',
            'phone' => $phone,
            'email' => $email,
            'region' => 'Yerevan',
            'city' => 'Yerevan',
            'address_line' => 'Marshal Baghramyan 24',
        ]);

        return $order->refresh();
    }

    /**
     * Move an order the way the write Actions do, so the listener — not a direct service
     * call — is what produces the notification. That is the wiring §3 asks for: any path
     * that legitimately changes a status has to reach the customer.
     */
    private function announce(Order $order, string $broadcastType, array $changedFields = ['status']): void
    {
        event(new OrderEvent(
            audit: AuditEvent::OrderStatusChanged,
            broadcastType: $broadcastType,
            entityIds: [(string) $order->id],
            targetType: 'order',
            targetId: (string) $order->id,
            hint: ['status' => $order->status->value],
            changedFields: $changedFields,
            customerUserId: $order->user_id,
        ));
    }

    /**
     * The exported template copy, read from the file the seeder and Templates use.
     *
     * @return array<string, array{emailSubject: array{hy: string, ru: string}, emailBody: array{hy: string, ru: string}, smsBody: array{hy: string, ru: string}}>
     */
    private function exportedTemplates(): array
    {
        try {
            $payload = json_decode(
                (string) file_get_contents(database_path('seeders/data/notification_templates.json')),
                true,
                512,
                JSON_THROW_ON_ERROR,
            );
        } catch (JsonException $e) {
            $this->fail('notification_templates.json is not readable: '.$e->getMessage());
        }

        $this->assertIsArray($payload['templates'] ?? null, 'notification_templates.json has no templates block');

        /** @var array<string, array{emailSubject: array{hy: string, ru: string}, emailBody: array{hy: string, ru: string}, smsBody: array{hy: string, ru: string}}> $templates */
        $templates = (array) $payload['templates'];

        return $templates;
    }

    /** @param  array<string, mixed>  $overrides */
    private function preferencesPayload(array $overrides = []): array
    {
        $groups = [];

        foreach (['orders', 'payments', 'backInStock', 'callbacks', 'security'] as $group) {
            $groups[$group] = ['email' => true, 'sms' => true];
        }

        foreach ($overrides as $group => $channels) {
            $groups[$group] = array_merge($groups[$group], (array) $channels);
        }

        return $groups;
    }

    /**
     * Send the GuestAccess cookie a bound browser would carry (audit F08): the
     * encrypted, server-issued proof that this browser owns a guest identity.
     *
     * Credentials are part of the send: the harness only attaches cookies to a
     * request made with credentials (the way client/src/services/http/client.ts
     * does it with `credentials: 'include'`), and the Origin makes Sanctum run
     * the stateful cookie pipeline, so the binding reads back as it would from
     * the browser.
     */
    private function guestBound(string $visitorId): static
    {
        return $this->withCredentials()
            ->withHeaders(['Origin' => 'http://localhost:3000'])
            ->withCookie(
                (string) config('lumex.communication.guest_access.cookie'),
                $this->app->make(GuestAccess::class)->token($visitorId)->getValue(),
            );
    }

    /* ------------------------------------------------------------ enqueue */

    public function test_a_status_change_queues_one_row_per_channel_and_rings_the_bell(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $order = $this->order(['user' => $this->customer()]);
        $order->forceFill(['status' => OrderStatus::Shipped])->save();

        $this->announce($order, 'order.dispatched');

        $email = OutboxMessage::query()->where('channel', 'email')->sole();
        $sms = OutboxMessage::query()->where('channel', 'sms')->sole();

        $this->assertSame('order_shipped', $email->template_key->value);
        $this->assertSame('queued', $email->status->value);
        $this->assertSame(0, (int) $email->attempts);
        $this->assertSame(self::CUSTOMER_EMAIL, $email->recipient);
        $this->assertSame('order', $email->related_entity_type);
        $this->assertSame((string) $order->id, $email->related_entity_id);
        $this->assertSame('hy', $email->locale);

        // Substitution actually happened: the customer never reads a literal token, and
        // nothing arrives that was not offered to the template.
        $this->assertStringNotContainsString('{{', (string) $email->subject);
        $this->assertStringNotContainsString('{{', (string) $email->body);
        $this->assertStringContainsString((string) $order->id, (string) $email->subject);
        $this->assertStringContainsString(
            str_replace('{{orderId}}', (string) $order->id, $this->exportedTemplates()['order_shipped']['emailSubject']['hy']),
            (string) $email->subject,
        );

        // SMS carries no subject, and its recipient is normalized for matching.
        $this->assertNull($sms->subject);
        $this->assertSame('37499123456', $sms->recipient_norm);
        $this->assertStringContainsString('https://lumex.test/track-order?orderId=', (string) $sms->body);

        // The rendered inputs are kept, which is what lets a later resend use today's copy.
        $this->assertSame('Ani Hakobyan', $email->vars['customerName']);
        $this->assertSame((string) $order->id, $email->vars['orderId']);

        Queue::assertPushed(DeliverOutboxMessage::class, 2);
        Queue::assertPushed(DeliverOutboxMessage::class, fn (DeliverOutboxMessage $job): bool => $job->outboxUuid === $email->uuid);

        $bell = InAppNotification::query()->sole();
        $this->assertSame('order_status', $bell->type->value);
        $this->assertSame($order->user_id, $bell->user_id);
        $this->assertSame(self::CUSTOMER_EMAIL, $bell->recipient_email);
        $this->assertSame('/account/orders/'.$order->id, $bell->link_url);
        $this->assertFalse((bool) $bell->read);

        $copy = json_decode(
            (string) file_get_contents(database_path('seeders/data/notification_bell_copy.json')),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );
        $this->assertSame(
            str_replace('{orderId}', (string) $order->id, $copy['title']['status']['hy']),
            $bell->title['hy'],
        );
        $this->assertSame(
            str_replace('{orderId}', (string) $order->id, $copy['body']['status']['ru']),
            $bell->body['ru'],
        );
    }

    public function test_internal_bookkeeping_and_unmapped_statuses_notify_nobody(): void
    {
        Queue::fake();

        $customer = $this->customer();
        $order = $this->order(['user' => $customer, 'status' => OrderStatus::Shipped]);

        // Fulfilment progress is staff-side bookkeeping: the customer already got the
        // "shipped" letter, so a second one for a warehouse click would train them to
        // ignore the mail that matters.
        $this->announce($order, 'order.fulfilled', ['fulfillment_status']);

        // `processing`/`pending` have no customer-facing template, so they pass silently
        // instead of sending a generic "something changed".
        $this->announce(
            $this->order(['user' => $customer, 'status' => OrderStatus::Processing]),
            'order.status.changed',
        );

        $this->assertSame(0, OutboxMessage::query()->count());
        $this->assertSame(0, InAppNotification::query()->count());
        Queue::assertNotPushed(DeliverOutboxMessage::class);
    }

    public function test_a_guest_order_reaches_the_contacts_they_typed_at_checkout(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $order = $this->order([
            'user' => null,
            'email' => 'Guest@Example.com',
            'phone' => '099123456',
            'visitor_id' => 'visitor-guest-1',
            'status' => OrderStatus::Shipped,
        ]);

        $this->announce($order, 'order.dispatched');

        $email = OutboxMessage::query()->where('channel', 'email')->sole();

        // The address is lower-cased on the way in — an email address is not case
        // sensitive and `guest@example.com` must not become a second subscriber — and the
        // phone is trunk-expanded, so 099… and +374 99… are one customer, not two trails.
        $this->assertSame('guest@example.com', $email->recipient);
        $this->assertSame('guest@example.com', $email->recipient_norm);
        $this->assertNull($email->user_id);

        $sms = OutboxMessage::query()->where('channel', 'sms')->sole();
        $this->assertSame('37499123456', $sms->recipient_norm);

        // Audit F08 — the typed email is a delivery address, not a bell credential:
        // the bell entry rides the visitor identity the placing browser is bound to,
        // and a guest has no account route, so the link points at public tracking.
        $bell = InAppNotification::query()->sole();
        $this->assertNull($bell->user_id);
        $this->assertNull($bell->recipient_email);
        $this->assertSame('visitor-guest-1', $bell->visitor_id);
        $this->assertStringContainsString('/track-order?orderId=', $bell->link_url);
    }

    public function test_an_order_with_nobody_to_reach_creates_nothing(): void
    {
        Queue::fake();

        $order = $this->order(['user' => null, 'email' => '', 'phone' => '', 'status' => OrderStatus::Shipped]);

        $this->announce($order, 'order.dispatched');

        $this->assertSame(0, OutboxMessage::query()->count());
        $this->assertSame(0, InAppNotification::query()->count(), 'a bell entry nobody can claim is junk, not a delivery');
        Queue::assertNotPushed(DeliverOutboxMessage::class);
    }

    public function test_a_channel_opt_out_stops_that_channel_and_is_audited_without_contacts(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $user = $this->customer();

        $this->actingAs($user)->putJson('/api/v1/account/notification-preferences', $this->preferencesPayload([
            'orders' => ['email' => false, 'sms' => true],
        ]))->assertOk();

        $order = $this->order(['user' => $user]);
        $order->forceFill(['status' => OrderStatus::Shipped])->save();
        $this->announce($order, 'order.dispatched');

        $this->assertSame(0, OutboxMessage::query()->where('channel', 'email')->count());
        $this->assertSame(1, OutboxMessage::query()->where('channel', 'sms')->count());

        // Opting out of everything silences even the bell-adjacent mail, but the customer
        // still sees the entry — an in-app notification is not an email.
        $this->assertSame(1, InAppNotification::query()->count());

        $audit = AuditLog::query()->where('event', AuditEvent::NotificationPreferenceUpdated->value)->sole();
        $this->assertSame('notificationPreference', $audit->target_type);
        $this->assertSame(false, $audit->metadata['channels']['orders']['email']);
        $this->assertArrayNotHasKey('email', $audit->metadata, 'the audit trail must not collect contact values');
        $this->assertStringNotContainsString(self::CUSTOMER_EMAIL, (string) json_encode($audit->metadata, JSON_THROW_ON_ERROR));
    }

    public function test_an_unknown_recipient_is_subscribed_to_everything(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $order = $this->order(['user' => $this->customer()]);
        $this->assertNull(NotificationPreference::query()->first());

        $order->forceFill(['status' => OrderStatus::Delivered])->save();
        $this->announce($order, 'order.status.changed');

        $this->assertSame(2, OutboxMessage::query()->count(), 'a customer who never opened the preferences screen must still get their letter');
    }

    /* ------------------------------------------------------------ delivery */

    public function test_a_row_becomes_sent_only_because_the_transport_accepted_it(): void
    {
        Queue::fake();

        $order = $this->order(['user' => $this->customer()]);
        $order->forceFill(['status' => OrderStatus::Shipped])->save();
        $this->announce($order, 'order.dispatched');

        $message = OutboxMessage::query()->where('channel', 'email')->sole();

        $accepted = [];
        Event::listen(MessageSent::class, function (MessageSent $event) use (&$accepted): void {
            $accepted[] = $event;
        });

        $delivered = app(Outbox::class)->deliver($message);

        $this->assertSame('sent', $delivered->status->value);
        $this->assertNotNull($delivered->sent_at);
        $this->assertSame(1, (int) $delivered->attempts);
        $this->assertNull($delivered->error);
        $this->assertSame(1, count($accepted), 'the row is sent because a real transport accepted a real message');

        // The message that left the building is the message the ledger describes.
        $sent = $accepted[0];
        $this->assertSame($delivered->transport_message_id, $sent->sent->getMessageId());
        $this->assertSame($delivered->subject, (string) $sent->message->getSubject());
        $this->assertStringContainsString((string) $order->id, (string) $sent->message->getTextBody());
        $this->assertSame([self::CUSTOMER_EMAIL], array_map(
            static fn ($address): string => $address->getAddress(),
            $sent->message->getTo(),
        ));

        $audit = AuditLog::query()->where('event', AuditEvent::NotificationSent->value)->sole();
        $this->assertSame('outbox', $audit->target_type);
        $this->assertSame($delivered->uuid, $audit->target_id);
        $this->assertSame($delivered->transport_message_id, $audit->metadata['transportMessageId']);

        // A second hand-off of the same row is a no-op, not a second email: the claim is
        // what makes the after-commit job and the scheduled sweep safe together.
        app(Outbox::class)->deliver($delivered->refresh());
        $this->assertSame(1, (int) $delivered->refresh()->attempts);
        $this->assertSame(1, count($accepted));
        $this->assertSame(1, AuditLog::query()->where('event', AuditEvent::NotificationSent->value)->count());
    }

    public function test_a_refusing_transport_retries_on_the_backoff_and_then_parks_with_its_words(): void
    {
        Queue::fake();

        $order = $this->order(['user' => $this->customer()]);
        $order->forceFill(['status' => OrderStatus::Shipped])->save();
        $this->announce($order, 'order.dispatched');

        $message = OutboxMessage::query()->where('channel', 'email')->sole();
        $reason = 'SMTP: 550 5.1.1 The email account that you tried to reach does not exist.';

        Mail::shouldReceive('send')->andThrow(new RuntimeException($reason));

        $max = (int) config('lumex.communication.outbox.max_attempts');
        $this->assertGreaterThan(1, $max);

        for ($attempt = 1; $attempt <= $max; $attempt++) {
            // Stand in for the lease: the sweep only hands over rows whose available_at
            // has passed, and the test clock has to catch up with the backoff it set.
            $message->refresh();

            if ($message->available_at !== null && $message->available_at->isFuture()) {
                $this->travelTo($message->available_at->copy()->addSecond());
            }

            $message = app(Outbox::class)->deliver($message);

            $this->assertSame($attempt, (int) $message->attempts);
            $this->assertSame($reason, $message->error, 'the ledger carries the transport\'s own words, not a generic failure');
            $this->assertSame(
                $attempt < $max ? 'queued' : 'failed',
                $message->status->value,
                'retries are bounded, and only a human moves a parked row again',
            );
        }

        $this->travelTo($message->available_at ?? now());
        $this->assertNull($message->refresh()->available_at, 'a parked row stops asking for another attempt');
        $this->assertNull($message->sent_at);

        $failure = AuditLog::query()->where('event', AuditEvent::NotificationFailed->value)->sole();
        $this->assertSame('outbox', $failure->target_type);
        $this->assertSame($max, $failure->metadata['attempts']);
        $this->assertStringContainsString('550', (string) $failure->metadata['reason']);

        $this->assertSame(0, AuditLog::query()->where('event', AuditEvent::NotificationSent->value)->count());
    }

    public function test_sms_turned_on_without_a_gateway_fails_instead_of_reporting_a_delivery(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $sms = OutboxMessage::query()->where('channel', 'sms')->sole();

        // The mailer must not be touched by an SMS row: a "sent" SMS backed by an email
        // send would be the exact simulation §3 forbids.
        Mail::shouldReceive('send')->never();

        $delivered = app(Outbox::class)->deliver($sms->refresh());

        $this->assertNotSame('sent', $delivered->status->value);
        $this->assertNull($delivered->sent_at);
        $this->assertStringContainsString('No SMS gateway is configured', (string) $delivered->error);
        $this->assertSame(0, AuditLog::query()->where('event', AuditEvent::NotificationSent->value)->count());
    }

    public function test_disabled_channels_produce_no_row_and_no_claim_of_failure(): void
    {
        Queue::fake();

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $this->assertSame(1, OutboxMessage::query()->count());
        $this->assertSame('email', OutboxMessage::query()->sole()->channel->value);
        Queue::assertPushed(DeliverOutboxMessage::class, 1);
    }

    public function test_a_template_with_no_copy_is_recorded_as_a_failure_rather_than_an_empty_email(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $admin = $this->admin();
        $copy = $this->exportedTemplates()['order_shipped'];

        // An editor deletes both translations of the body and keeps the SMS. The email must
        // then fail visibly instead of sending a blank message or sitting in `queued`.
        app(Templates::class)->save(NotificationTemplateKey::OrderShipped, [
            'emailSubject' => $copy['emailSubject'],
            'emailBody' => ['hy' => '   ', 'ru' => ''],
            'smsBody' => $copy['smsBody'],
        ], $admin);

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $email = OutboxMessage::query()->where('channel', 'email')->sole();
        $this->assertSame('failed', $email->status->value);
        $this->assertSame('The template has no copy for this channel and locale.', $email->error);
        $this->assertNull($email->sent_at);
        $this->assertSame('queued', OutboxMessage::query()->where('channel', 'sms')->sole()->status->value);

        Mail::shouldReceive('send')->never();
        $this->assertSame('failed', app(Outbox::class)->deliver($email->refresh())->status->value);
    }

    /* ------------------------------------------------------------- the bell */

    /**
     * Placeholder copy on purpose. These tests are about who may read a row, and the
     * bilingual wording is asserted from the exported JSON in the enqueue tests above —
     * retyping Armenian here would only create a fourth place for it to be wrong.
     *
     * @return \Closure(array<string, mixed>): InAppNotification
     */
    private function bellPusher(): \Closure
    {
        $bell = app(NotificationCenter::class);

        return static function (array $identity) use ($bell): InAppNotification {
            return $bell->push(
                InAppNotificationType::OrderStatus,
                ['hy' => 'Order update', 'ru' => 'Order update'],
                ['hy' => 'Your order moved.', 'ru' => 'Your order moved.'],
                $identity + ['linkUrl' => '/account/orders'],
            );
        };
    }

    public function test_the_bell_only_ever_returns_rows_addressed_to_the_caller(): void
    {
        Queue::fake();

        $push = $this->bellPusher();
        $visitor = $push(['visitorId' => 'visitor-1']);
        $guest = $push(['email' => 'guest@example.com']);
        $account = $this->customer();
        $own = $push(['userId' => $account->id, 'email' => self::CUSTOMER_EMAIL]);

        // An unrecognized identity is an empty bell, not a 401: the widget polls before
        // anybody has signed in and would read an error as an outage.
        $empty = $this->getJson('/api/v1/notifications');
        $empty->assertOk();
        $this->assertSame([], $empty->json());

        $this->postJson('/api/v1/notifications/read-all')->assertOk()->assertJson(['ok' => true, 'count' => 0]);

        // Audit F08 — a caller-supplied claim is an identifier, not a credential:
        // asking for somebody else's bucket by name yields nothing, for guests and
        // for the email bucket alike (it only ever opens for the account's own session).
        $this->getJson('/api/v1/notifications?visitorId=visitor-1')
            ->assertOk()
            ->assertJsonCount(0);

        $this->getJson('/api/v1/notifications?email=guest@example.com')
            ->assertOk()
            ->assertJsonCount(0);

        $this->getJson('/api/v1/notifications?visitorId=unknown-visitor')
            ->assertOk()
            ->assertJsonCount(0);

        // The bound browser — the one the server issued the cookie to when it
        // established the identity — is the only reader of the visitor bucket, and
        // it may mark its own entry read.
        $this->guestBound('visitor-1')
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.id', $visitor->uuid);

        $this->guestBound('visitor-1')
            ->patchJson('/api/v1/notifications/'.$visitor->uuid.'/read')
            ->assertOk()
            ->assertJsonPath('id', $visitor->uuid)
            ->assertJsonPath('read', true);

        // A session's own identity opens its own buckets and nothing a stranger
        // typed alongside them. The guest cookie is dropped first — withCookie()
        // persists, and a different browser profile would not carry it.
        $this->defaultCookies = [];
        $this->actingAs($account)
            ->getJson('/api/v1/notifications?email=guest@example.com')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.id', $own->uuid)
            ->assertJsonPath('0.userId', (string) $account->id)
            ->assertJsonPath('0.recipientEmail', self::CUSTOMER_EMAIL)
            ->assertJsonPath('0.linkUrl', '/account/orders');
    }

    public function test_marking_one_read_checks_ownership_before_it_writes(): void
    {
        Queue::fake();

        $mine = $this->customer();
        $theirs = $this->customer('stranger@example.com', '+374 91 11 22 33');

        $push = $this->bellPusher();
        $own = $push(['userId' => $mine->id]);
        $stranger = $push(['userId' => $theirs->id]);

        // The unclaimed probe goes first: actingAs() sticks for the rest of the test, so
        // an "anonymous" request made afterwards would silently be this customer's.
        $this->patchJson('/api/v1/notifications/'.$own->uuid.'/read')->assertForbidden();

        $this->actingAs($mine)->patchJson('/api/v1/notifications/'.$own->uuid.'/read')
            ->assertOk()
            ->assertJsonPath('id', $own->uuid)
            ->assertJsonPath('read', true);

        $row = $own->refresh();
        $this->assertTrue((bool) $row->read);
        $this->assertNotNull($row->read_at);

        // The uuid exists and belongs to somebody else: 403, not 404, and nothing written.
        $this->actingAs($mine)->patchJson('/api/v1/notifications/'.$stranger->uuid.'/read')
            ->assertForbidden()
            ->assertJsonPath('code', 'FORBIDDEN');
        $untouched = $stranger->refresh();
        $this->assertFalse((bool) $untouched->read);
        $this->assertNull($untouched->read_at);

        // A uuid that does not exist is a 404 — the row is absent, not somebody else's.
        $this->actingAs($mine)
            ->patchJson('/api/v1/notifications/a0000000-0000-4000-8000-000000000009/read')
            ->assertNotFound();
    }

    public function test_read_all_reports_how_many_entries_actually_flipped(): void
    {
        Queue::fake();

        $mine = $this->customer();
        $theirs = $this->customer('stranger2@example.com', '+374 91 33 44 55');

        $push = $this->bellPusher();
        $push(['userId' => $mine->id]);
        $push(['userId' => $mine->id]);
        $already = $push(['userId' => $mine->id, 'read' => true]);
        $notMine = $push(['userId' => $theirs->id]);

        $this->actingAs($mine)->postJson('/api/v1/notifications/read-all')
            ->assertOk()
            ->assertJson(['ok' => true, 'count' => 2]);

        // The count is the badge's arithmetic: two flipped, one was already read, and the
        // stranger's entry is untouched.
        $this->assertSame(0, InAppNotification::query()->where('user_id', $mine->id)->where('read', false)->count());
        $this->assertTrue((bool) $already->refresh()->read);
        $this->assertFalse((bool) $notMine->refresh()->read);
    }

    /* --------------------------------------------------------- account side */

    public function test_the_preferences_screen_is_the_account_and_ignores_any_contact_in_the_body(): void
    {
        Queue::fake();

        $account = $this->customer();

        // Both probes come before the first actingAs(): the session sticks for the rest of
        // the test, so an "anonymous" request made later would be this customer's.
        $this->getJson('/api/v1/account/notification-preferences')->assertUnauthorized();
        $this->putJson('/api/v1/account/notification-preferences', $this->preferencesPayload())
            ->assertUnauthorized();

        $default = $this->actingAs($account)->getJson('/api/v1/account/notification-preferences');
        $default->assertOk();

        // No row yet means every channel is on — the customer who never opened the screen
        // still gets their letter — and the contact values come from the account, so the
        // wire shape shows what the store actually has on file.
        $payload = $default->json();
        $this->assertSame('pref-'.$account->id, $payload['id']);
        $this->assertSame((string) $account->id, $payload['userId']);
        $this->assertSame(self::CUSTOMER_EMAIL, $payload['email']);
        $this->assertSame(self::CUSTOMER_PHONE, $payload['phone']);

        foreach (NotificationEventGroup::cases() as $group) {
            $this->assertSame(
                ['email' => true, 'sms' => true],
                $payload[$group->value],
                "group {$group->value} defaults to every channel on",
            );
        }

        // A contact in the body is not a rule, so it is dropped rather than trusted: the
        // saved row still belongs to this account.
        $this->actingAs($account)->putJson('/api/v1/account/notification-preferences', [
            'orders' => ['email' => false, 'sms' => true],
            'payments' => ['email' => true, 'sms' => true],
            'backInStock' => ['email' => true, 'sms' => true],
            'callbacks' => ['email' => true, 'sms' => true],
            'security' => ['email' => true, 'sms' => true],
            'email' => 'somebody-else@example.com',
        ])->assertOk()->assertJsonPath('orders.email', false);

        $row = NotificationPreference::query()->sole();
        $this->assertSame($account->id, $row->user_id);
        $this->assertSame(self::CUSTOMER_EMAIL, $row->email);
        $this->assertSame('37499123456', $row->phone_digits);
        $this->assertFalse($row->channels['orders']['email']);

        // Saving replaces the whole object: the screen posts all five groups, so a second
        // save is a rewrite and not a merge that could resurrect a channel by accident.
        $this->actingAs($account)->putJson('/api/v1/account/notification-preferences', [
            'orders' => ['email' => true, 'sms' => true],
            'payments' => ['email' => false, 'sms' => false],
            'backInStock' => ['email' => true, 'sms' => true],
            'callbacks' => ['email' => true, 'sms' => true],
            'security' => ['email' => true, 'sms' => true],
        ])->assertOk()->assertJsonPath('orders.email', true)->assertJsonPath('payments.sms', false);

        $this->assertSame(1, NotificationPreference::query()->count(), 'one save, one row');
        $this->assertSame(2, AuditLog::query()->where('event', AuditEvent::NotificationPreferenceUpdated->value)->count());

        // A partial body is refused: an absent group resolves to "all on", which would
        // silently un-mute a channel the customer switched off.
        $this->actingAs($account)->putJson('/api/v1/account/notification-preferences', [
            'orders' => ['email' => false],
        ])->assertStatus(422);

        $this->actingAs($account)->putJson('/api/v1/account/notification-preferences', [
            'orders' => ['email' => 'yes'],
            'payments' => ['email' => true, 'sms' => true],
            'backInStock' => ['email' => true, 'sms' => true],
            'callbacks' => ['email' => true, 'sms' => true],
            'security' => ['email' => true, 'sms' => true],
        ])->assertStatus(422);
    }

    public function test_message_history_is_scoped_to_the_session_and_not_to_an_id_in_the_url(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        // Before any actingAs(): the session sticks, and a delivery log with no session is
        // a 401 rather than somebody else's history.
        $this->getJson('/api/v1/account/messages')->assertUnauthorized();

        $mine = $this->customer();
        $stranger = $this->customer('stranger3@example.com', '+374 91 55 66 77');

        // A guest order the customer later signed in with: the rows know only the email
        // and phone they typed at checkout.
        $guestOrder = $this->order(['user' => null, 'status' => OrderStatus::Shipped]);
        $this->announce($guestOrder, 'order.dispatched');

        // An order placed while signed in, but shipped to somebody else's contact details:
        // only the user id can connect these rows to this account.
        $spouseOrder = $this->order([
            'user' => $mine,
            'email' => 'spouse@example.com',
            'phone' => '+374 91 77 88 99',
            'status' => OrderStatus::Delivered,
        ]);
        $this->announce($spouseOrder, 'order.status.changed');

        $history = $this->actingAs($mine)->getJson('/api/v1/account/messages');
        $history->assertOk();
        $rows = $history->json();

        $this->assertCount(4, $rows, 'two channels for each order, and the guest rows are claimable by the account');
        $this->assertSame(
            [(string) $spouseOrder->id, (string) $spouseOrder->id, (string) $guestOrder->id, (string) $guestOrder->id],
            array_map(static fn (array $row): string => (string) $row['relatedEntityId'], $rows),
            'newest first',
        );

        foreach ($rows as $row) {
            $this->assertArrayNotHasKey('recipient_norm', $row, 'the matching key is not part of the wire shape');
            $this->assertContains($row['channel'], ['email', 'sms']);
        }

        // The stranger sees nothing: no id in the URL means no way to ask for another
        // customer's delivery log.
        $this->actingAs($stranger)->getJson('/api/v1/account/messages')->assertOk()->assertJsonCount(0);
    }

    /* --------------------------------------------------------- the ledger */

    public function test_the_ledger_is_a_filtered_query_and_not_a_page_of_everything(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $admin = $this->admin();
        $manager = $this->staff('ledger-'.substr(uniqid(), -4), [Capability::OUTBOX]);
        $nobody = $this->staff('no-grant-'.substr(uniqid(), -4), []);

        $this->getJson('/api/v1/admin/outbox')->assertUnauthorized();
        $this->getJson('/api/v1/admin/outbox/export')->assertUnauthorized();

        $customer = $this->customer();

        $shipped = $this->order(['user' => $customer, 'status' => OrderStatus::Shipped]);
        $this->announce($shipped, 'order.dispatched');

        $delivered = $this->order(['user' => $customer, 'status' => OrderStatus::Delivered]);
        $this->announce($delivered, 'order.status.changed');

        $this->assertSame(4, OutboxMessage::query()->count());

        // The grant, not the admin role, is what gates the screen: a manager who holds
        // `outbox` reads the ledger, and a staff member who holds nothing cannot. The
        // resend probe uses a row that exists, because binding runs before the grant check
        // and an unknown uuid would answer 404 instead of the 403 under test.
        $existing = OutboxMessage::query()->orderBy('id')->first();
        $this->assertNotNull($existing);
        $this->actingAs($nobody)->getJson('/api/v1/admin/outbox')->assertForbidden();
        $this->actingAs($nobody)->getJson('/api/v1/admin/outbox/export')->assertForbidden();
        $this->actingAs($nobody)
            ->postJson('/api/v1/admin/outbox/'.$existing->uuid.'/resend')
            ->assertForbidden();
        $this->assertSame(4, OutboxMessage::query()->count(), 'a refused resend creates no second row');
        $this->actingAs($manager)->getJson('/api/v1/admin/outbox')->assertOk()->assertJsonPath('total', 4);

        $page = $this->actingAs($admin)->getJson('/api/v1/admin/outbox?pageSize=1');
        $page->assertOk();
        $this->assertSame(4, $page->json('total'));
        $this->assertSame(4, $page->json('totalPages'));
        $this->assertSame(1, $page->json('pageSize'));
        $this->assertCount(1, $page->json('items'));
        $this->assertSame(
            (string) $delivered->id,
            $page->json('items.0.relatedEntityId'),
            'newest first, so the row an operator is looking for is on page one',
        );

        $wire = $this->actingAs($admin)->getJson('/api/v1/admin/outbox?pageSize=4')->json('items.0');
        $this->assertMatchesRegularExpression('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $wire['id']);
        $this->assertSame('sms', $wire['channel']);
        $this->assertArrayNotHasKey('recipient_norm', $wire, 'the matching key is an index, not a column the API exposes');
        $this->assertArrayNotHasKey('vars', $wire);
        $this->assertArrayNotHasKey('subject', $wire, 'an SMS has no subject, and an explicit null would render differently');

        // Every filter is SQL, and the screen's `'all'` sentinels are accepted and ignored.
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?channel=email')->assertOk()->assertJsonPath('total', 2);
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?channel=all')->assertOk()->assertJsonPath('total', 4);
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?channel=telepathy')->assertOk()->assertJsonPath('total', 4);
        $this->actingAs($admin)
            ->getJson('/api/v1/admin/outbox?templateKey=order_shipped')
            ->assertOk()
            ->assertJsonPath('total', 2);
        $this->actingAs($admin)
            ->getJson('/api/v1/admin/outbox?q=order_delivered')
            ->assertOk()
            ->assertJsonPath('total', 2);

        // The haystack includes the row uuid, as the ledger screen's own filter does, so a
        // search term has to be something that cannot appear inside one — a bare order id
        // would also match every uuid containing that digit. An address finds the email rows
        // only: an SMS is addressed to a number and its copy carries no address.
        $this->actingAs($admin)
            ->getJson('/api/v1/admin/outbox?q='.self::CUSTOMER_EMAIL)
            ->assertOk()
            ->assertJsonPath('total', 2);
        // `from` is a lower bound, so a date in the future empties the ledger, and `to`
        // covers the whole day it names rather than its first instant.
        $this->actingAs($admin)
            ->getJson('/api/v1/admin/outbox?from='.now()->addDay()->toDateString())
            ->assertOk()
            ->assertJsonCount(0, 'items');
        $this->actingAs($admin)
            ->getJson('/api/v1/admin/outbox?to='.now()->toDateString())
            ->assertOk()
            ->assertJsonPath('total', 4);

        // Status is a fact about a transport, so the filter only narrows once something has
        // actually been delivered. The email row is the one with a transport here: SMS is
        // enabled but has no gateway, and a row that cannot be delivered stays a failure.
        app(Outbox::class)->deliver(OutboxMessage::query()->where('channel', 'email')->orderBy('id')->first());
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?status=sent')->assertOk()->assertJsonPath('total', 1);
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?status=queued')->assertOk()->assertJsonPath('total', 3);
        $this->actingAs($admin)->getJson('/api/v1/admin/outbox?status=failed')->assertOk()->assertJsonCount(0, 'items');
    }

    public function test_export_is_the_whole_filtered_set_and_not_a_page(): void
    {
        Queue::fake();
        config(['lumex.communication.outbox.sms_enabled' => true]);

        $admin = $this->admin();

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $this->actingAs($admin)->getJson('/api/v1/admin/outbox/export')
            ->assertOk()
            ->assertJsonCount(2)
            ->assertJsonMissingPath('page');

        $this->actingAs($admin)->getJson('/api/v1/admin/outbox/export?channel=email')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.recipient', self::CUSTOMER_EMAIL);
    }

    public function test_resend_is_a_new_row_that_carries_the_copy_the_editor_just_fixed(): void
    {
        Queue::fake();

        $admin = $this->admin();
        $noGrant = $this->staff('no-grant-'.substr(uniqid(), -4), []);

        $this->getJson('/api/v1/admin/outbox')->assertUnauthorized();
        $this->getJson('/api/v1/admin/outbox/export')->assertUnauthorized();

        // An editor has deleted the shipped letter's body, over the same HTTP surface the
        // screen uses. The enqueue that follows is honest about it: the row is parked as a
        // failure rather than queued as an empty email.
        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Shipped', 'ru' => 'Shipped'],
            'emailBody' => ['hy' => '', 'ru' => ''],
            'smsBody' => ['hy' => 'sms', 'ru' => 'sms'],
            'expectedVersion' => 1,
        ])->assertOk()->assertJsonPath('version', 2);

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $original = OutboxMessage::query()->sole();
        $this->assertSame('failed', $original->status->value);
        $this->assertSame(0, (int) $original->attempts, 'a row that never left is not an attempt');

        // The fix arrives over the same endpoint, and the resend has to pick it up:
        // resending yesterday's blank wording would resend the problem.
        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Shipped', 'ru' => 'Shipped'],
            'emailBody' => ['hy' => 'Fixed copy {{orderId}}', 'ru' => ''],
            'smsBody' => ['hy' => 'sms', 'ru' => 'sms'],
            'expectedVersion' => 2,
        ])->assertOk()->assertJsonPath('version', 3);

        $this->actingAs($noGrant)->postJson('/api/v1/admin/outbox/'.$original->uuid.'/resend')->assertForbidden();
        $this->assertSame(1, OutboxMessage::query()->count(), 'a refused resend creates no second row');

        $resent = $this->actingAs($admin)->postJson('/api/v1/admin/outbox/'.$original->uuid.'/resend');
        $resent->assertCreated()->assertJsonPath('status', 'queued');
        $this->assertNotSame($original->uuid, $resent->json('id'), 'resending appends to the trail, it does not rewrite it');
        $this->assertSame(1, $resent->json('resentCount'));
        $this->assertSame(0, $resent->json('attempts'));
        $this->assertSame('Fixed copy '.$order->id, $resent->json('body'));
        $this->assertSame((string) $order->id, $resent->json('relatedEntityId'));
        $this->assertSame('order', $resent->json('relatedEntityType'));

        $first = $original->refresh();
        $this->assertSame('failed', $first->status->value, 'the parked row keeps its own outcome');
        $this->assertSame(0, (int) $first->resent_count);
        $this->assertArrayNotHasKey('resentCount', OutboxMessageResource::wire($first));

        $audit = AuditLog::query()->where('event', AuditEvent::OutboxMessageResent->value)->sole();
        $this->assertSame($original->uuid, $audit->metadata['originalId']);
        $this->assertSame($admin->name, $audit->metadata['actor']);
        $this->assertSame('email', $audit->metadata['channel']);

        Queue::assertPushed(DeliverOutboxMessage::class, fn (DeliverOutboxMessage $job): bool => $job->outboxUuid === $resent->json('id'));
    }

    public function test_a_resend_of_a_row_with_no_copy_parks_instead_of_queueing_a_blank(): void
    {
        Queue::fake();

        $admin = $this->admin();

        $blanked = $this->exportedTemplates()['order_shipped'];
        app(Templates::class)->save(NotificationTemplateKey::OrderShipped, [
            'emailSubject' => $blanked['emailSubject'],
            'emailBody' => ['hy' => '', 'ru' => ''],
            'smsBody' => $blanked['smsBody'],
        ], $admin);

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $original = OutboxMessage::query()->sole();

        // Still no copy: the resend is recorded as a failure with the reason, not handed to
        // the queue as a message that cannot be rendered.
        $resent = $this->actingAs($admin)->postJson('/api/v1/admin/outbox/'.$original->uuid.'/resend');
        $resent->assertCreated()->assertJsonPath('status', 'failed');
        $this->assertNull($resent->json('sentAt'));

        Queue::assertNotPushed(DeliverOutboxMessage::class);
        $this->assertSame(
            'The template has no copy for this channel and locale.',
            OutboxMessage::query()->where('uuid', $resent->json('id'))->sole()->error,
        );
    }

    /* --------------------------------------------------- the copy editor */

    public function test_the_editor_lists_every_key_in_enum_order_over_the_defaults(): void
    {
        $admin = $this->admin();
        $manager = $this->staff('ledger-'.substr(uniqid(), -4), [Capability::OUTBOX]);
        $nobody = $this->staff('no-grant-'.substr(uniqid(), -4), []);

        $this->getJson('/api/v1/admin/notification-templates')->assertUnauthorized();
        $this->putJson('/api/v1/admin/notification-templates/order_shipped', [])->assertUnauthorized();
        $this->actingAs($nobody)->getJson('/api/v1/admin/notification-templates')->assertForbidden();

        // Reading the copy belongs to whoever can read the ledger — it is the second tab of
        // one screen — while rewriting it is `settings`, which only an admin holds.
        $managerIndex = $this->actingAs($manager)->getJson('/api/v1/admin/notification-templates');
        $managerIndex->assertOk()->assertJsonCount(count(NotificationTemplateKey::cases()));
        $this->actingAs($manager)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'x', 'ru' => 'x'],
            'emailBody' => ['hy' => 'x', 'ru' => 'x'],
            'smsBody' => ['hy' => 'x', 'ru' => 'x'],
        ])->assertForbidden();
        $this->assertSame(0, NotificationTemplate::query()->count(), 'a refused save writes nothing');

        $rows = $this->actingAs($admin)->getJson('/api/v1/admin/notification-templates')->json();

        $this->assertSame(
            array_map(static fn (NotificationTemplateKey $key): string => $key->value, NotificationTemplateKey::cases()),
            array_map(static fn (array $row): string => $row['key'], $rows),
            'the editor lists the enum, in the enum\'s order, so a missing key is visible',
        );

        foreach ($rows as $row) {
            foreach (['emailSubject', 'emailBody', 'smsBody'] as $field) {
                $this->assertArrayHasKey('hy', $row[$field]);
                $this->assertArrayHasKey('ru', $row[$field], "{$row['key']}.{$field} omits a locale the editor binds");
            }

            $this->assertSame(1, $row['version'], 'an untouched template is still version 1 for the optimistic lock');
            $this->assertArrayNotHasKey('updatedBy', $row, 'nothing has edited it, so there is nobody to name');
        }

        // The defaults are the exported copy, not a transcription of it.
        $exported = $this->exportedTemplates();
        $shipped = $rows[3];
        $this->assertSame('order_shipped', $shipped['key']);
        $this->assertSame($exported['order_shipped']['emailSubject'], $shipped['emailSubject']);
        $this->assertSame($exported['order_shipped']['emailBody'], $shipped['emailBody']);
        $this->assertSame(
            ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
            $shipped['variables'],
            'the token allow-list is code, so the editor offers what the renderer will accept',
        );
    }

    public function test_saving_copy_bumps_the_version_and_refuses_a_stale_editor(): void
    {
        Queue::fake();

        $admin = $this->admin();

        $saved = $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Order {{orderId}}', 'ru' => 'Order {{orderId}}'],
            'emailBody' => ['hy' => 'Body {{orderId}}', 'ru' => ''],
            'smsBody' => ['hy' => '', 'ru' => ''],
            'expectedVersion' => 1,
        ]);
        $saved->assertOk()->assertJsonPath('version', 2)->assertJsonPath('updatedBy', $admin->name);

        $row = NotificationTemplate::query()->where('key', 'order_shipped')->sole();
        $this->assertSame(NotificationEventGroup::Orders, $row->event_group);
        $this->assertSame(['customerName', 'orderId', 'total', 'status', 'trackingUrl'], $row->variables);
        $this->assertSame($admin->id, $row->updated_by_id);

        // The audit answers "why did the customer get that wording" with the before and
        // after, which the message row alone cannot. The first save has no before: the row
        // did not exist, so the exported default is what it replaced.
        $audit = AuditLog::query()->where('event', AuditEvent::NotificationTemplateUpdated->value)->sole();
        $this->assertSame('order_shipped', $audit->target_id);
        $this->assertSame(2, $audit->metadata['version']);
        $this->assertNull($audit->metadata['before']);
        $this->assertSame('Order {{orderId}}', $audit->metadata['after']['emailSubject']['hy']);
        $this->assertSame('notificationTemplate', $audit->target_type);
        $this->assertSame($admin->email, $audit->actor_email);

        // Two editors in the same screen: the second one to save loses, loudly.
        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Stale', 'ru' => ''],
            'emailBody' => ['hy' => 'Stale', 'ru' => ''],
            'smsBody' => ['hy' => '', 'ru' => ''],
            'expectedVersion' => 1,
        ])->assertStatus(409)->assertJsonPath('code', 'VERSION_CONFLICT');

        $this->assertSame(
            2,
            NotificationTemplate::query()->where('key', 'order_shipped')->sole()->version,
            'a conflicted save writes nothing',
        );

        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Order {{orderId}}', 'ru' => ''],
            'emailBody' => ['hy' => 'Body {{orderId}}', 'ru' => ''],
            'smsBody' => ['hy' => '', 'ru' => ''],
            'expectedVersion' => 2,
        ])->assertOk()->assertJsonPath('version', 3);

        // The stored row now wins over the exported default on every read.
        $this->actingAs($admin)->getJson('/api/v1/admin/notification-templates')
            ->assertOk()
            ->assertJsonPath('3.version', 3)
            ->assertJsonPath('3.emailSubject.hy', 'Order {{orderId}}')
            ->assertJsonPath('0.emailSubject.hy', $this->exportedTemplates()['order_new']['emailSubject']['hy']);

        $this->actingAs($admin)
            ->putJson('/api/v1/admin/notification-templates/not_a_template', [
                'emailSubject' => ['hy' => 'x', 'ru' => 'x'],
                'emailBody' => ['hy' => 'x', 'ru' => 'x'],
                'smsBody' => ['hy' => 'x', 'ru' => 'x'],
            ])
            ->assertNotFound()
            ->assertJsonPath('code', 'NOT_FOUND');

        // A sparse body would delete a translation, so all three fields are required and
        // only hy/ru are accepted.
        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'x', 'ru' => 'x'],
            'emailBody' => ['hy' => 'x'],
        ])->assertStatus(422);

        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'x', 'ru' => 'x', 'en' => 'x'],
            'emailBody' => ['hy' => 'x', 'ru' => 'x'],
            'smsBody' => ['hy' => 'x', 'ru' => 'x'],
        ])->assertStatus(422);
    }

    public function test_copy_an_admin_saves_is_what_the_next_customer_receives(): void
    {
        Queue::fake();

        $admin = $this->admin();

        $this->actingAs($admin)->putJson('/api/v1/admin/notification-templates/order_shipped', [
            'emailSubject' => ['hy' => 'Subject', 'ru' => ''],
            'emailBody' => ['hy' => 'Edited copy for {{customerName}} · {{orderId}}', 'ru' => ''],
            'smsBody' => ['hy' => '', 'ru' => ''],
        ])->assertOk();

        $order = $this->order(['user' => $this->customer(), 'status' => OrderStatus::Shipped]);
        $this->announce($order, 'order.dispatched');

        $email = OutboxMessage::query()->where('channel', 'email')->sole();
        $this->assertSame('Subject', $email->subject);
        $this->assertStringContainsString('Edited copy for Ani Hakobyan · '.$order->id, (string) $email->body);
        $this->assertStringNotContainsString('{{', (string) $email->body, 'no literal token reaches a customer');
    }

    public function test_seeding_is_idempotent_and_never_rolls_back_an_edit(): void
    {
        $this->seed(NotificationTemplatesSeeder::class);

        // `key` is cast to the enum on the model, so the plucked column is a list of cases.
        $keys = array_map(
            static fn (mixed $key): string => $key instanceof NotificationTemplateKey ? $key->value : (string) $key,
            NotificationTemplate::query()->orderBy('key')->pluck('key')->all(),
        );
        $expected = NotificationTemplateKey::values();
        sort($expected);

        $this->assertSame($expected, $keys, 'every key the code can render has a row: a hole sends nothing');
        $this->assertSame(count($expected), NotificationTemplate::query()->count());
        $this->assertSame('system', NotificationTemplate::query()->where('key', 'order_shipped')->sole()->updated_by);

        $admin = $this->admin();
        $edited = $this->exportedTemplates()['order_shipped'];
        app(Templates::class)->save(NotificationTemplateKey::OrderShipped, [
            'emailSubject' => $edited['emailSubject'],
            'emailBody' => ['hy' => 'Editor copy', 'ru' => ''],
            'smsBody' => $edited['smsBody'],
        ], $admin);

        // Re-seeding must not undo copy an editor corrected, and must not add a second row.
        $this->seed(NotificationTemplatesSeeder::class);
        $this->assertSame(count($expected), NotificationTemplate::query()->count());

        $row = NotificationTemplate::query()->where('key', 'order_shipped')->sole();
        $this->assertSame('Editor copy', $row->email_body['hy'], 'the re-seed left the corrected body alone');
        $this->assertSame($edited['emailSubject']['hy'], $row->email_subject['hy'], 'and did not roll the subject back either');
        $this->assertSame(2, (int) $row->version);
    }
}
