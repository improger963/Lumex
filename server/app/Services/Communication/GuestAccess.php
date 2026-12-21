<?php

namespace App\Services\Communication;

use Illuminate\Contracts\Cookie\Factory as CookieFactory;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Server-bound guest identity for the notification bell (audit F08).
 *
 * The bell used to answer whatever `visitorId`/`email` string a caller typed,
 * which meant anyone could read another guest's bucket by claiming its address.
 * This is the same class of mistake ChatAccess already fixes for threads: a
 * caller-supplied identifier is not a credential. The bell therefore answers a
 * guest only through this encrypted HttpOnly cookie, issued by the server at
 * the moments a guest identity is genuinely established — placing a guest
 * order, or opening a support thread. Possession of the cookie is the proof;
 * claiming the same string in a request body is not.
 *
 * Issuance happens only server-side: CheckoutController::place() and
 * ChatEngine::startOrUpdate() call bind() after the server has persisted the
 * visitor identity. An endpoint that bound on demand would let an attacker
 * claim a victim's visitorId and receive a binding of their own choosing.
 *
 * Audit D10 closes that door for good: binding is not "the server persisted the
 * identity", it is "the server established this identity FOR THIS BROWSER".
 * GuestIdentity decides that and is the only caller of bind() — a browser that
 * merely claims a visitor id gets the thread it opened, never the credential.
 *
 * The cookie rides the same path as Laravel's own cookies (queued through the
 * factory, wrapped by Sanctum's EncryptCookies), and HttpOnly + SameSite=Lax
 * keep it out of XSS reach and off cross-site requests — exactly the posture
 * ChatAccess established for the chat binding.
 */
final class GuestAccess
{
    public function __construct(private readonly CookieFactory $cookies) {}

    /**
     * Bind this browser to the visitor identity the server just established.
     * Slides the expiry with each re-bind so the cookie never outlives the
     * guest's activity.
     */
    public function bind(string $visitorId): void
    {
        $clean = trim($visitorId);

        if ($clean === '') {
            return;
        }

        $this->cookies->queue($this->make(mb_substr($clean, 0, 64)));
    }

    /**
     * The visitor identity this browser is bound to, or null. A tampered,
     * expired or foreign payload means "no binding" rather than an error: the
     * bell answers an unbound guest with an empty list, exactly as before, so
     * a lost cookie degrades to silence — never to somebody else's inbox.
     */
    public function boundVisitorId(Request $request): ?string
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

        if (! is_array($decoded) || ! isset($decoded['v'], $decoded['exp'])) {
            return null;
        }

        if ((int) $decoded['exp'] < Carbon::now()->getTimestamp()) {
            return null;
        }

        return is_string($decoded['v']) && $decoded['v'] !== '' ? $decoded['v'] : null;
    }

    /**
     * The cookie value for the current binding, for the rare caller that needs
     * it itself (a test asserting the issued cookie, or a re-bind after the
     * visitor identity was replaced).
     */
    public function token(string $visitorId): Cookie
    {
        return $this->make(mb_substr(trim($visitorId), 0, 64));
    }

    private function name(): string
    {
        return (string) config('lumex.communication.guest_access.cookie', 'lumex_guest_access');
    }

    private function make(string $visitorId): Cookie
    {
        $ttlDays = max(1, (int) config('lumex.communication.guest_access.ttl_days', 30));

        $value = encrypt((string) json_encode([
            'v' => $visitorId,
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
