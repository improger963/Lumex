<?php

namespace Tests\Feature;

use App\Enums\AccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderStatus;
use App\Events\ChatEvent;
use App\Models\AuditLog;
use App\Models\ChatConversation;
use App\Models\ChatMessage;
use App\Models\InAppNotification;
use App\Models\Order;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Communication\ChatAccess;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Symfony\Component\HttpFoundation\Cookie;
use Tests\TestCase;

/**
 * Contract coverage for Backend V9 §3 (support conversations).
 *
 * Three things are pinned here, and they are the three the storefront cannot work
 * without: the mock's error vocabulary and counter arithmetic (so swapping the
 * transport changes nothing the customer sees), thread ownership (a guessed
 * visitorId must not read a transcript), and the staff surface (inbox, unread
 * clearing, assignment, the order link) including what it must NOT leak to a
 * visitor.
 *
 * Visitor requests carry an Origin from the stateful domain: that is what makes
 * Sanctum run the session + cookie pipeline, which is the only way the ChatAccess
 * binding can be issued and read back as a browser would.
 */
final class ChatContractTest extends TestCase
{
    use RefreshDatabase;

    private const VISITOR = 'vis-test-visitor-1';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        config(['sanctum.stateful' => ['localhost:3000']]);
    }

    /* ------------------------------------------------------------ helpers */

    /**
     * A browser in backend mode: credentials are sent (client/src/services/http/
     * client.ts uses `credentials: 'include'`), and without them Laravel would not
     * even attach the cookies to the request.
     */
    private function visitor(): static
    {
        return $this->withCredentials()->withHeaders(['Origin' => 'http://localhost:3000']);
    }

    /** Send the binding cookie a bound browser would carry. */
    private function bound(string $conversationUuid): static
    {
        $conversation = ChatConversation::query()->where('uuid', $conversationUuid)->firstOrFail();

        return $this->visitor()->withCookie(
            (string) config('lumex.communication.chat.access_cookie'),
            $this->app->make(ChatAccess::class)->token($conversation)->getValue(),
        );
    }

    /**
     * Forget the binding, the way a different browser profile would. withCookie()
     * persists for the rest of the test, so an "unbound" request has to say so.
     */
    private function unbound(): static
    {
        $this->defaultCookies = [];

        return $this->visitor();
    }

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

    /** Open a thread the way the widget does and return [uuid, conversation]. */
    private function openThread(string $visitorId = self::VISITOR): array
    {
        $response = $this->visitor()->postJson('/api/v1/chat/conversation', [
            'visitorId' => $visitorId,
            'name' => 'Անի Հակոբյան',
            'contact' => 'ani@example.com',
            'locale' => 'hy',
        ])->assertOk();

        return [(string) $response->json('conversation.id'), $response];
    }

    /* -------------------------------------------------------------- tests */

    public function test_empty_browser_gets_an_empty_thread_and_a_binding_on_open(): void
    {
        $empty = $this->visitor()->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk();

        $empty->assertJsonPath('conversation', null)
            ->assertJsonPath('messages', []);

        $this->assertIsBool($empty->json('withinWorkingHours'));

        [, $opened] = $this->openThread();

        $cookieName = (string) config('lumex.communication.chat.access_cookie');
        $opened->assertCookie($cookieName);

        // HttpOnly is part of the privacy model: the transcript binding must not be
        // readable by page script, only sent back by the browser.
        $cookie = collect($opened->headers->getCookies())
            ->first(fn (Cookie $c): bool => $c->getName() === $cookieName);

        $this->assertInstanceOf(Cookie::class, $cookie);
        $this->assertTrue($cookie->isHttpOnly());
        $this->assertSame('lax', $cookie->getSameSite());

        $conversation = ChatConversation::query()->firstOrFail();
        $this->assertSame('Անի Հակոբյան', $conversation->visitor_name);
        $this->assertSame('ani@example.com', $conversation->visitor_contact_lower);
        $this->assertSame('open', $conversation->status->value);

        $this->assertSame(
            'chat.conversation.opened',
            (string) AuditLog::query()->where('event', 'chat.conversation.opened')->value('event'),
        );
        $this->assertSame('chat', AuditLog::query()->where('event', 'chat.conversation.opened')->value('target_type'));

        // A bound browser now reads its own thread.
        $this->bound((string) $conversation->uuid)
            ->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk()
            ->assertJsonPath('conversation.id', $conversation->uuid);
    }

    public function test_a_guessed_visitor_id_cannot_read_or_hijack_another_thread(): void
    {
        [$uuid] = $this->openThread();
        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Կարո՞ղ եմ պատվերը փոխել',
        ])->assertOk();

        // Same visitorId (it is generated in localStorage, not secret), no binding,
        // and a contact the attacker does not know.
        $this->unbound()->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk()
            ->assertJsonPath('conversation', null);

        $this->unbound()->postJson('/api/v1/chat/conversation', [
            'visitorId' => self::VISITOR,
            'name' => 'Ուրիշ Անուն',
            'contact' => 'intruder@example.com',
        ])->assertForbidden()->assertJsonPath('code', 'CHAT_ACCESS_DENIED');

        // The binding is also checked against the thread: a valid cookie for thread A
        // does not unlock a request naming a different visitor.
        $other = ChatConversation::query()->create([
            'uuid' => 'a0000000-0000-4000-8000-000000000001',
            'visitor_id' => 'vis-other-visitor',
            'visitor_name' => 'Նոյ',
            'visitor_contact' => 'noy@example.com',
            'visitor_contact_lower' => 'noy@example.com',
            'status' => 'open',
            'locale' => 'hy',
            'unread_by_admin' => 0,
            'unread_by_visitor' => 0,
            'last_message_at' => now(),
        ]);

        $this->bound((string) $other->uuid)
            ->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk()
            ->assertJsonPath('conversation', null);
    }

    public function test_contact_knowledge_alone_never_rebinds_a_thread_with_content(): void
    {
        [$uuid] = $this->openThread();

        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Հարց պատվերի մասին',
        ])->assertOk();

        // Audit S02 — an unbound browser that types the EXACT contact the thread
        // was opened with is still denied: contact knowledge is not a credential.
        $this->unbound()->postJson('/api/v1/chat/conversation', [
            'visitorId' => self::VISITOR,
            'name' => 'Անի Հակոբյան',
            'contact' => 'ani@example.com',
        ])->assertForbidden()->assertJsonPath('code', 'CHAT_ACCESS_DENIED');

        // And the transcript stays closed to that browser.
        $this->unbound()->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk()
            ->assertJsonPath('conversation', null);

        // An EMPTY shell is not adopted either: adopting it would hand the original
        // visitor's profile (name/contact) to whoever claims the visitor id, so a
        // browser that lost its cookie gets a fresh thread carrying its own profile.
        $shell = ChatConversation::query()->create([
            'uuid' => 'a0000000-0000-4000-8000-000000000002',
            'visitor_id' => 'vis-shell-visitor',
            'visitor_name' => 'Օրիգինալ Անուն',
            'visitor_contact' => 'owner@example.com',
            'visitor_contact_lower' => 'owner@example.com',
            'status' => 'open',
            'locale' => 'hy',
            'unread_by_admin' => 0,
            'unread_by_visitor' => 0,
        ]);

        $fresh = $this->unbound()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-shell-visitor',
            'name' => 'Նոր Անուն',
            'contact' => 'new@example.com',
        ])->assertOk();

        $this->assertNotSame((string) $shell->uuid, (string) $fresh->json('conversation.id'));
        $this->assertSame('Նոր Անուն', $fresh->json('conversation.visitorName'));
        // The opened thread, the untouched shell, and the fresh thread: three rows,
        // and the shell's profile is still the original visitor's.
        $this->assertSame(3, ChatConversation::query()->count(), 'the empty shell is left alone, not adopted');
        $this->assertSame('Օրիգինալ Անուն', (string) ChatConversation::query()->where('uuid', $shell->uuid)->value('visitor_name'));
    }

    public function test_visitor_messages_auto_reply_once_and_count_unread(): void
    {
        [$uuid] = $this->openThread();
        $bound = $this->bound($uuid);

        $first = $bound->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Բարև Ձեզ',
            'locale' => 'hy',
        ])->assertOk();

        $first->assertJsonPath('conversation.unreadByAdmin', 1)
            ->assertJsonPath('conversation.unreadByVisitor', 1);

        $roles = array_column($first->json('messages'), 'senderRole');
        $this->assertSame(['visitor', 'system'], $roles);
        $this->assertNotSame('', $first->json('messages.1.text'));

        // Second contact inside the cooldown: acknowledged once, never twice.
        $second = $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Կա հարց ևս',
            'locale' => 'hy',
        ])->assertOk();

        $second->assertJsonPath('conversation.unreadByAdmin', 2)
            ->assertJsonPath('conversation.unreadByVisitor', 1)
            ->assertJsonPath('conversation.lastMessagePreview', 'Կա հարց ևս');

        $this->assertSame(3, ChatMessage::query()->count());

        // The visitor opened the widget: their side is read.
        $this->bound($uuid)->postJson('/api/v1/chat/read', ['visitorId' => self::VISITOR])
            ->assertNoContent();

        $this->assertSame(0, (int) ChatConversation::query()->where('uuid', $uuid)->value('unread_by_visitor'));
    }

    public function test_staff_inbox_read_reply_and_the_customer_bell(): void
    {
        [$uuid] = $this->openThread();
        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Ո՞ր օրը կհասնի պատվերը',
        ])->assertOk();

        $admin = $this->admin();

        $inbox = $this->actingAs($admin)->getJson('/api/v1/admin/chat/conversations?status=open&q=Հակոբյան')
            ->assertOk();

        $inbox->assertJsonPath('0.id', $uuid)
            ->assertJsonPath('0.visitorName', 'Անի Հակոբյան')
            ->assertJsonPath('0.unreadByAdmin', 1);

        // A filter that cannot match must not leak the row either.
        $this->actingAs($admin)->getJson('/api/v1/admin/chat/conversations?q=Zzzz')->assertOk()->assertJson([]);

        $thread = $this->actingAs($admin)->getJson('/api/v1/admin/chat/conversations/'.$uuid)->assertOk();
        $thread->assertJsonPath('conversation.unreadByAdmin', 0)
            ->assertJsonPath('messages.0.senderRole', 'visitor');

        $this->assertSame(0, (int) ChatConversation::query()->where('uuid', $uuid)->value('unread_by_admin'));

        $reply = $this->actingAs($admin)->postJson('/api/v1/admin/chat/conversations/'.$uuid.'/messages', [
            'text' => 'Կեսօրից հետո',
        ])->assertOk();

        // Two are unread for the visitor: the acknowledgement the first message
        // triggered, and this reply (mockApiCommunication.ts:1075 + :1194).
        $reply->assertJsonPath('message.senderRole', 'admin')
            ->assertJsonPath('message.senderName', $admin->name)
            ->assertJsonPath('conversation.unreadByAdmin', 0)
            ->assertJsonPath('conversation.unreadByVisitor', 2)
            ->assertJsonPath('conversation.status', 'open');

        // The customer's bell got a real row (§3 admin notifications), addressed to
        // the guest because the thread was opened anonymously.
        $notification = InAppNotification::query()->where('type', 'chat_reply')->firstOrFail();
        $this->assertSame(self::VISITOR, $notification->visitor_id);
        $this->assertNull($notification->user_id);
        $this->assertSame('#open-chat', $notification->link_url);
        $this->assertSame($uuid, $notification->related_entity_id);
        $this->assertStringContainsString($admin->name, $notification->title['ru']);

        // The visitor sees the reply but never the staff-only columns.
        $visitorThread = $this->bound($uuid)->getJson('/api/v1/chat/conversation?visitorId='.self::VISITOR)
            ->assertOk();

        $visitorThread->assertJsonPath('conversation.unreadByVisitor', 2)
            ->assertJsonCount(3, 'messages');

        $encoded = (string) json_encode($visitorThread->json(), JSON_THROW_ON_ERROR);

        $this->assertArrayNotHasKey('internalNotes', $visitorThread->json('conversation'));
        $this->assertArrayNotHasKey('assignedManagerId', $visitorThread->json('conversation'));
        // The normalized contact is a server-side lookup key, never wire data.
        $this->assertStringNotContainsString('visitorContactLower', $encoded);
        $this->assertStringNotContainsString('visitor_contact_lower', $encoded);

        $this->assertGreaterThanOrEqual(1, AuditLog::query()->where('event', 'chat.message.sent')->count());
        $this->assertGreaterThanOrEqual(1, AuditLog::query()->where('event', 'chat.conversation.read')->count());
    }

    public function test_inbox_bookkeeping_status_assignee_note_and_order(): void
    {
        [$uuid] = $this->openThread();
        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Շնորհակալություն',
        ])->assertOk();

        $admin = $this->admin();
        $manager = $this->staff('manager-one', [], 'manager');

        $patched = $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, [
            'status' => 'closed',
            'assignedManagerId' => (string) $manager->id,
            'internalNotes' => 'Հարցը logistics-ից է',
        ])->assertOk();

        $patched->assertJsonPath('status', 'closed')
            ->assertJsonPath('assignedManagerName', 'manager-one')
            ->assertJsonPath('internalNotes', 'Հարցը logistics-ից է');

        // An omitted key leaves the note alone; an empty string clears it.
        $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, ['status' => 'open'])
            ->assertOk()->assertJsonPath('internalNotes', 'Հարցը logistics-ից է');

        $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, ['internalNotes' => ''])
            ->assertOk()->assertJsonPath('internalNotes', null);

        // Only an account that can actually answer may be handed a thread.
        $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, [
            'assignedManagerId' => '999999',
        ])->assertStatus(400)->assertJsonPath('code', 'INVALID_MANAGER');

        $customer = $this->staff('shopper', []);
        $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, [
            'assignedManagerId' => (string) $customer->id,
        ])->assertStatus(400)->assertJsonPath('code', 'INVALID_MANAGER');

        // The dropdown lists staff who hold `chats`, not the customer.
        $options = $this->actingAs($admin)->getJson('/api/v1/admin/chat/staff')->assertOk()->json();
        $this->assertContains((string) $manager->id, array_column($options, 'id'));
        $this->assertNotContains((string) $customer->id, array_column($options, 'id'));

        // §3 order-related conversations.
        $order = Order::query()->create([
            'order_number' => 'ORD-CHAT-'.uniqid(),
            'status' => OrderStatus::Pending,
            'payment_status' => OrderPaymentStatus::Unpaid,
            'fulfillment_status' => OrderFulfillmentStatus::Unfulfilled,
            'delivery_status' => OrderDeliveryStatus::None,
            'payment_method' => 'cash_on_delivery',
            'currency' => 'AMD',
            'subtotal_minor' => 10000,
            'discount_minor' => 0,
            'tax_minor' => 0,
            'delivery_fee_minor' => 0,
            'total_minor' => 10000,
            'placed_at' => now(),
        ]);

        $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, ['orderId' => '424242'])
            ->assertStatus(422)->assertJsonPath('code', 'INVALID_ORDER');

        $linked = $this->actingAs($admin)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, [
            'orderId' => (string) $order->id,
        ])->assertOk();

        $linked->assertJsonPath('orderId', (string) $order->id)
            ->assertJsonPath('orderNumber', $order->order_number);

        $this->assertSame($order->id, (int) ChatConversation::query()->where('uuid', $uuid)->value('order_id'));
    }

    public function test_chats_capability_gates_the_inbox(): void
    {
        [$uuid] = $this->openThread();

        // First, while no account is set: actingAs() leaves the user resolved for the
        // rest of the test, so an anonymous probe cannot come last.
        $this->getJson('/api/v1/admin/chat/conversations')->assertUnauthorized();

        $ordersOnly = $this->staff('orders-desk', ['orders']);

        $this->actingAs($ordersOnly)->getJson('/api/v1/admin/chat/conversations')->assertForbidden();
        $this->actingAs($ordersOnly)->getJson('/api/v1/admin/chat/conversations/'.$uuid)->assertForbidden();
        $this->actingAs($ordersOnly)->postJson('/api/v1/admin/chat/conversations/'.$uuid.'/messages', [
            'text' => 'ուղիղ հաղորդագրություն',
        ])->assertForbidden();
        $this->actingAs($ordersOnly)->patchJson('/api/v1/admin/chat/conversations/'.$uuid, ['status' => 'closed'])
            ->assertForbidden();
        $this->actingAs($ordersOnly)->getJson('/api/v1/admin/chat/staff')->assertForbidden();

        // A manager with the seeded grant can.
        $this->actingAs($this->staff('desk', [], 'manager'))
            ->getJson('/api/v1/admin/chat/conversations')
            ->assertOk();
    }

    public function test_chat_error_vocabulary_matches_the_client_contract(): void
    {
        // No thread yet, no profile in the message: the mock's CHAT_PROFILE_REQUIRED.
        $this->visitor()->postJson('/api/v1/chat/messages', [
            'visitorId' => 'vis-no-profile',
            'text' => 'Բարև',
        ])->assertStatus(400)->assertJsonPath('code', 'CHAT_PROFILE_REQUIRED');

        [$uuid] = $this->openThread();
        $bound = $this->bound($uuid);

        $bound->postJson('/api/v1/chat/messages', ['visitorId' => self::VISITOR, 'text' => '   '])
            ->assertStatus(400)->assertJsonPath('code', 'EMPTY_MESSAGE');

        $bound->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => str_repeat('ա', 2001),
        ])->assertStatus(400)->assertJsonPath('code', 'MESSAGE_TOO_LONG');

        $this->visitor()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-bad-profile',
            'name' => 'Ա',
            'contact' => 'x',
        ])->assertStatus(400)->assertJsonPath('code', 'INVALID_CHAT_PROFILE');

        $this->assertDatabaseCount('chat_conversations', 1);
    }

    public function test_per_visitor_budget_is_enforced_server_side(): void
    {
        [$uuid] = $this->openThread();

        // 1..10 spends the window; the eleventh is refused.
        for ($i = 1; $i <= 10; $i++) {
            $this->bound($uuid)->postJson('/api/v1/chat/messages', [
                'visitorId' => self::VISITOR,
                'text' => 'Հաղորդագրություն '.$i,
            ])->assertOk();
        }

        $blocked = $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Տասնմեկ',
        ])->assertStatus(429);

        $blocked->assertJsonPath('code', 'RATE_LIMITED');
        $this->assertIsInt($blocked->json('details.retryAfterSeconds'));

        // Another visitor on the same origin is unaffected: the budget is per visitor,
        // not per IP (a shared connection is not one abuser). The conversation POST
        // binds that browser to the new thread, exactly as the widget's flow does;
        // the message then rides the binding, not the visitor id alone.
        $second = $this->unbound()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-second-visitor',
            'name' => 'Միկա',
            'contact' => '+37499000000',
        ])->assertOk();

        $this->bound((string) $second->json('conversation.id'))->postJson('/api/v1/chat/messages', [
            'visitorId' => 'vis-second-visitor',
            'text' => 'Բարև',
        ])->assertOk();
    }

    public function test_a_signed_in_customer_rebinds_their_own_thread(): void
    {
        $customer = $this->staff('buyer', []);

        $this->visitor()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-first-device',
            'name' => 'Վահե',
            'contact' => 'vahe@example.com',
        ], ['Accept' => 'application/json'])->assertOk();

        $uuid = (string) ChatConversation::query()->value('uuid');

        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => 'vis-first-device',
            'text' => 'Ես ստորագրված եմ',
        ])->assertOk();

        ChatConversation::query()->where('uuid', $uuid)->update(['user_id' => $customer->id]);

        // A second device: neither the binding cookie nor the first visitorId, but the
        // account owns the thread, so it is found and re-bound instead of being
        // refused or duplicated (the audit S02 contact-knowledge path is gone; the
        // owner session is the only verified re-bind here).
        $second = $this->actingAs($customer)->unbound()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-second-device',
            'name' => 'Վահե',
            'contact' => 'vahe@example.com',
        ])->assertOk();

        $second->assertJsonPath('conversation.id', $uuid);
        $this->assertSame(1, ChatConversation::query()->count());
        $this->assertSame('vis-second-device', (string) ChatConversation::query()->value('visitor_id'));

        // A third device carrying the binding from the second one: the cookie plus the
        // account is enough, the visitorId does not have to match yet.
        $this->bound($uuid)->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-third-device',
            'name' => 'Վահե',
            'contact' => 'vahe@example.com',
        ])->assertOk()->assertJsonPath('conversation.id', $uuid);

        $this->assertSame(1, ChatConversation::query()->count());
        $this->assertSame('vis-third-device', ChatConversation::query()->value('visitor_id'));
    }

    public function test_read_receipts_ride_actual_counter_transitions_only(): void
    {
        // BUG-009: the GET↔broadcast echo loop. Every staff thread GET used to
        // re-broadcast chat.read, which the inbox treated as "thread changed,
        // refetch" — an infinite loop while a manager had the thread open. The
        // receipt must ride an actual unread-counter transition only.
        $receipts = [];
        Event::listen(ChatEvent::class, function (ChatEvent $event) use (&$receipts): void {
            if ($event->broadcastType === 'chat.read' && ! $event->forAdminInbox) {
                $receipts[] = $event->payload['readerRole'];
            }
        });

        [$uuid] = $this->openThread();
        $this->bound($uuid)->postJson('/api/v1/chat/messages', [
            'visitorId' => self::VISITOR,
            'text' => 'Ի՞նչ ժամին կհասնի պատվերը',
        ])->assertOk();

        $admin = $this->admin();

        // First staff open: unread 1 -> 0 is a real transition, receipt + audit.
        $this->actingAs($admin)->getJson('/api/v1/admin/chat/conversations/'.$uuid)->assertOk();
        $this->assertSame(['staff'], $receipts);

        // A second GET with nothing to clear must not echo a receipt.
        $this->actingAs($admin)->getJson('/api/v1/admin/chat/conversations/'.$uuid)->assertOk();
        $this->assertSame(['staff'], $receipts);

        // A staff reply makes the visitor unread again: the visitor receipt
        // fires once, on the transition, and never on a repeat.
        $this->actingAs($admin)->postJson('/api/v1/admin/chat/conversations/'.$uuid.'/messages', [
            'text' => 'Կեսօրից հետո',
        ])->assertOk();

        $this->bound($uuid)->postJson('/api/v1/chat/read', ['visitorId' => self::VISITOR])
            ->assertNoContent();
        $this->assertSame(['staff', 'visitor'], $receipts);

        $this->bound($uuid)->postJson('/api/v1/chat/read', ['visitorId' => self::VISITOR])
            ->assertNoContent();
        $this->assertSame(['staff', 'visitor'], $receipts);
    }

    public function test_an_authenticated_customer_write_binds_the_thread_for_realtime(): void
    {
        // BUG-009: `private-chat.{uuid}` authorizes the account owner
        // (routes/channels.php), so a signed-in customer's widget only gets
        // staff replies over Reverb once the write binds user_id.
        $customer = $this->staff('buyer-realtime', []);

        $this->visitor()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-realtime-1',
            'name' => 'Վահե',
            'contact' => 'vahe@example.com',
        ])->assertOk();

        $uuid = (string) ChatConversation::query()->value('uuid');
        $this->assertNull(ChatConversation::query()->where('uuid', $uuid)->value('user_id'));

        $this->bound($uuid)->actingAs($customer)->postJson('/api/v1/chat/messages', [
            'visitorId' => 'vis-realtime-1',
            'text' => 'Ստորագրված հաղորդագրություն',
        ])->assertOk();

        $this->assertSame(
            $customer->id,
            ChatConversation::query()->where('uuid', $uuid)->value('user_id')
        );
    }

    public function test_a_plain_read_never_binds_the_account_to_a_thread(): void
    {
        // Privilege-expansion guard: user_id would let the account subscribe to
        // the private chat channel from ANY device. The binding cookie, not the
        // account, owns a thread until someone actually writes.
        $customer = $this->staff('reader-realtime', []);

        $this->visitor()->postJson('/api/v1/chat/conversation', [
            'visitorId' => 'vis-read-only',
            'name' => 'Նոնե',
            'contact' => 'none@example.com',
        ])->assertOk();

        $uuid = (string) ChatConversation::query()->value('uuid');

        $this->bound($uuid)->actingAs($customer)
            ->getJson('/api/v1/chat/conversation?visitorId=vis-read-only')
            ->assertOk();

        $this->assertNull(ChatConversation::query()->where('uuid', $uuid)->value('user_id'));
    }
}
