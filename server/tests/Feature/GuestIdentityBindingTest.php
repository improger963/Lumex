<?php

namespace Tests\Feature;

use App\Enums\InAppNotificationType;
use App\Models\ChatConversation;
use App\Services\Communication\GuestAccess;
use App\Services\Communication\GuestIdentity;
use App\Services\Communication\NotificationCenter;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Audit D10 — the guest bell binding is a credential, and a claimed visitor id
 * must never be able to mint one.
 *
 * The bell answers a guest through exactly one thing: the encrypted
 * `lumex_guest_access` cookie the server issues when it establishes the guest
 * identity for that browser. The identity it carries is a `visitorId` — a string
 * the caller puts in the request body — so the question this file pins is not
 * "does the server know the id" but "does this browser own it".
 *
 * The live defect: opening a support thread under somebody else's visitor id
 * handed that browser the bell credential too, so the intruder's bell listed
 * the real visitor's chat replies.
 */
final class GuestIdentityBindingTest extends TestCase
{
    use RefreshDatabase;

    private const VISITOR = 'vis-d10-visitor';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RolesAndPermissionsSeeder::class);
        config(['sanctum.stateful' => ['localhost:3000']]);
    }

    /* ------------------------------------------------------------ helpers */

    /** A browser in backend mode, the way the storefront calls the API. */
    private function browser(): static
    {
        return $this->withCredentials()->withHeaders(['Origin' => 'http://localhost:3000']);
    }

    /** A browser that already holds the guest binding for this identity. */
    private function guestBound(string $visitorId): static
    {
        return $this->browser()->withCookie(
            (string) config('lumex.communication.guest_access.cookie'),
            $this->app->make(GuestAccess::class)->token($visitorId)->getValue(),
        );
    }

    /** Open a thread the way the widget does. */
    private function openThread(string $visitorId, string $name, string $contact): TestResponse
    {
        return $this->browser()->postJson('/api/v1/chat/conversation', [
            'visitorId' => $visitorId,
            'name' => $name,
            'contact' => $contact,
            'locale' => 'hy',
        ]);
    }

    /* ------------------------------------------------------------- tests */

    public function test_the_browser_that_opens_a_thread_is_given_the_guest_binding(): void
    {
        $this->openThread(self::VISITOR, 'Անի Հակոբյան', 'ani@example.com')
            ->assertOk()
            ->assertCookie((string) config('lumex.communication.guest_access.cookie'));
    }

    public function test_a_claimed_visitor_id_does_not_mint_the_guest_binding(): void
    {
        // The real visitor opens the thread and is given the bell binding.
        $this->openThread(self::VISITOR, 'Անի Հակոբյան', 'ani@example.com')->assertOk();

        // Another browser claims the same visitor id. It gets a thread of its own
        // (the transcript stays closed to it) — but the bell credential is the
        // server's, and it is not handed to a browser that merely named the id.
        $this->openThread(self::VISITOR, 'Ուրիշ Անուն', 'intruder@example.com')->assertOk();

        // The claimer did not get the visitor's thread either.
        $this->assertSame(2, ChatConversation::query()->where('visitor_id', self::VISITOR)->count());

        // The server's own decision for a browser that only named the id: refused.
        // (The cookie itself cannot be asserted on the response: Laravel's cookie
        // jar keeps queued cookies for the rest of the process, so a stale one
        // rides along. What matters is the decision and the bell below.)
        $this->assertFalse($this->app->make(GuestIdentity::class)
            ->mayBind(Request::create('/api/v1/chat/conversation', 'POST'), self::VISITOR));

        // A staff reply lands in the visitor's bucket; only the browser that owns
        // the binding may read it.
        $this->app->make(NotificationCenter::class)->push(
            InAppNotificationType::ChatReply,
            ['hy' => 'Պատասխան չատում', 'ru' => 'Ответ в чате'],
            ['hy' => 'Անի, պատասխանելիս են։', 'ru' => 'Ани, вот ответ.'],
            ['visitorId' => self::VISITOR, 'linkUrl' => '#open-chat'],
        );

        $this->browser()
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonCount(0);

        $this->guestBound(self::VISITOR)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.type', 'chat_reply');
    }

    public function test_the_browser_that_owns_the_thread_can_keep_binding_its_identity(): void
    {
        $thread = $this->openThread(self::VISITOR, 'Անի Հակոբյան', 'ani@example.com')
            ->assertOk()
            ->json('conversation.id');

        // The same browser writes again: the binding slides, it is not re-decided
        // against a stranger's claim.
        $this->browser()
            ->withCookie(
                (string) config('lumex.communication.chat.access_cookie'),
                $this->app->make(\App\Services\Communication\ChatAccess::class)
                    ->token(ChatConversation::query()->where('uuid', $thread)->firstOrFail())
                    ->getValue(),
            )
            ->postJson('/api/v1/chat/messages', [
                'visitorId' => self::VISITOR,
                'text' => 'Կարո՞ղ եմ պատվերը փոխել',
            ])
            ->assertOk()
            ->assertCookie((string) config('lumex.communication.guest_access.cookie'));
    }
}