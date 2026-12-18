<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Issues the readable CSRF synchronizer cookie (`lumex_csrf`) expected by
 * client/src/services/http/client.ts.
 *
 * The cookie is intentionally NOT HttpOnly: the SPA reads it and echoes it
 * through the `x-csrf-token` header on unsafe requests (double-submit).
 * The authoritative session cookie stays HttpOnly.
 *
 * Its value IS the session's own CSRF token, which is the only value that can
 * satisfy the guard: `statefulApi()` makes Sanctum run Laravel's
 * VerifyCsrfToken for requests carrying a first-party Origin/Referer, and that
 * middleware compares `x-csrf-token` against `Session::token()`. A
 * self-generated token here would look equivalent but 419 every mutating
 * request from a real browser (cart, checkout, chat, admin), because nothing
 * would ever compare against it.
 *
 * Re-issued whenever it drifts, because the token rotates with the session
 * (login, logout, regenerate) and a stale cookie is a guaranteed 419.
 */
class IssueCsrfCookie
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $cookieName = (string) config('lumex.csrf.cookie', 'lumex_csrf');

        if ($request->hasSession()) {
            $token = (string) $request->session()->token();

            if ($token !== '' && ! hash_equals((string) $request->cookies->get($cookieName, ''), $token)) {
                $response->headers->setCookie(cookie(
                    name: $cookieName,
                    value: $token,
                    minutes: (int) config('session.lifetime', 120),
                    path: '/',
                    domain: config('session.domain'),
                    secure: (bool) config('session.secure'),
                    httpOnly: false,
                    raw: false,
                    sameSite: config('session.same_site', 'lax'),
                ));
            }
        }

        return $response;
    }
}
