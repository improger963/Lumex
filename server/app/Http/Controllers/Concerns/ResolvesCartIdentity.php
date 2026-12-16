<?php

namespace App\Http\Controllers\Concerns;

use App\Models\User;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Shopper identity for the public cart / checkout surface (Backend V6 §05/§06/§30).
 *
 * An authenticated principal always wins; a guest is carried by an opaque token
 * presented in the `X-Cart-Token` header (SPA/localStorage) or the `lumex_cart`
 * http-only cookie (no-JS, cross-refresh persistence). The token is issued lazily
 * the first time a guest cart is created and re-sent on the response. It is
 * identity, NEVER authorization — every engine call still passes it to
 * CartEngine/CheckoutEngine::assertOwnership so a token can only touch its own
 * cart (§36).
 */
trait ResolvesCartIdentity
{
    private const CART_COOKIE = 'lumex_cart';

    /** Opportunistically resolve the logged-in shopper without forcing auth. */
    protected function shopper(Request $request): ?User
    {
        if ($request->user() instanceof User) {
            return $request->user();
        }

        try {
            return $request->user('sanctum');
        } catch (\Throwable) {
            return null;
        }
    }

    /** The presented guest token (header first, then cookie); null when absent. */
    protected function guestToken(Request $request): ?string
    {
        $header = trim((string) $request->header('X-Cart-Token', ''));
        if ($header !== '') {
            return $header;
        }

        $cookie = trim((string) $request->cookie(self::CART_COOKIE, ''));

        return $cookie !== '' ? $cookie : null;
    }

    /**
     * Attach the guest token as an http-only cookie when the engine just minted a
     * guest cart. Signed + http-only + lax; never SameSite=none (CSRF-adjacent §30).
     */
    protected function rememberGuestToken(Request $request, ?string $issued): ?Cookie
    {
        if ($issued === null || $issued === '' || $this->shopper($request) !== null) {
            return null;
        }

        return cookie()
            ->forever(self::CART_COOKIE, $issued)
            ->withPath('/')
            ->withHttpOnly(true)
            ->withSecure($request->secure())
            ->withSameSite('lax');
    }
}
