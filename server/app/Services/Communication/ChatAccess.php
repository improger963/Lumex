<?php

namespace App\Services\Communication;

use App\Models\ChatConversation;
use Illuminate\Contracts\Cookie\Factory as CookieFactory;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Binding between one browser and one guest support thread (V9 §3 privacy).
 *
 * `visitorId` arrives from localStorage and is built with Math.random() in
 * client/src/lib/notifications.ts: stable, guessable-looking, but not a secret.
 * IndexedDB made that harmless — a thread only ever lived on the machine that
 * created it. Once threads move server-side, "knows visitorId" cannot mean
 * "may read the transcript", so this binder issues an encrypted HttpOnly cookie
 * naming the conversation, and every visitor-side read or write requires it.
 *
 * A cookie rather than a body token is deliberate: HttpOnly keeps the transcript
 * out of reach of XSS; SameSite=Lax (the session default) means a cross-site POST
 * cannot carry it, so the binding also answers the CSRF surface; and the client
 * contract does not have to grow a field the mock never returned.
 *
 * The value is queued through the cookie factory rather than written onto a
 * response: that puts it on the same path as Laravel's own cookies, so Sanctum's
 * EncryptCookies wraps and unwraps it symmetrically and this class only ever has
 * to reason about its own payload.
 *
 * Losing the cookie is harmless only in the sense that degrades safely: a
 * browser without a binding never re-attaches to an existing thread by
 * knowing its contact (audit S02 — contact knowledge is not a credential).
 * It is refused, or given a fresh empty thread, and the transcript stays
 * closed. Verified recovery (OTP / account linkage) is a separate product
 * flow.
 */
final class ChatAccess
{
    public function __construct(private readonly CookieFactory $cookies) {}

    /**
     * Bind this browser to the conversation. Issued on every visitor-side mutation
     * so the expiry slides with real activity and a rotated payload cannot outlive
     * the thread it points at.
     */
    public function queue(ChatConversation $conversation): void
    {
        $this->cookies->queue($this->make($conversation));
    }

    /**
     * The thread this browser is bound to, or null. A tampered, expired or foreign
     * payload means "no binding" rather than an error: the widget should fall back
     * to opening a thread, not show a failure to a customer who restored a profile.
     */
    public function boundConversationId(Request $request): ?string
    {
        $payload = (string) $request->cookies->get($this->name(), '');

        if ($payload === '') {
            return null;
        }

        try {
            $decoded = json_decode(decrypt($payload, false), true, flags: JSON_THROW_ON_ERROR);
        } catch (\Throwable) {
            return null;
        }

        if (! is_array($decoded) || ! isset($decoded['c'], $decoded['exp'])) {
            return null;
        }

        if ((int) $decoded['exp'] < Carbon::now()->getTimestamp()) {
            return null;
        }

        return is_string($decoded['c']) && $decoded['c'] !== '' ? $decoded['c'] : null;
    }

    /** True when this browser is bound to exactly this thread. */
    public function verifies(Request $request, ChatConversation $conversation): bool
    {
        $bound = $this->boundConversationId($request);

        return $bound !== null && hash_equals($bound, (string) $conversation->uuid);
    }

    /**
     * A copy of the binding for the current thread, for the rare caller that needs
     * the value itself (a test asserting the cookie, or a re-bind after the thread
     * row was replaced).
     */
    public function token(ChatConversation $conversation): Cookie
    {
        return $this->make($conversation);
    }

    private function name(): string
    {
        return (string) config('lumex.communication.chat.access_cookie', 'lumex_chat_access');
    }

    private function make(ChatConversation $conversation): Cookie
    {
        $ttlDays = max(1, (int) config('lumex.communication.chat.access_ttl_days', 30));

        $value = encrypt((string) json_encode([
            'c' => $conversation->uuid,
            'exp' => Carbon::now()->addDays($ttlDays)->getTimestamp(),
        ]), false);

        return $this->cookies->make(
            name: $this->name(),
            value: $value,
            minutes: $ttlDays * 24 * 60,
            path: (string) config('session.path', '/'),
            domain: config('session.domain'),
            secure: (bool) config('session.secure', false),
            httpOnly: true,
            raw: false,
            sameSite: (string) config('session.same_site', 'lax'),
        );
    }
}
