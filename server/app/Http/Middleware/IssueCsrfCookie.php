<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Issues the readable CSRF synchronizer cookie (`lumex_csrf`) expected by
 * client/src/services/http/client.ts.
 *
 * The cookie is intentionally NOT HttpOnly: the SPA reads it and echoes it
 * through the `x-csrf-token` header on unsafe requests (double-submit).
 * The authoritative session cookie stays HttpOnly. The token is bound to
 * the session so it rotates with it.
 */
class IssueCsrfCookie
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $cookieName = (string) config('lumex.csrf.cookie', 'lumex_csrf');

        if ($request->hasSession() && ! $request->cookies->has($cookieName)) {
            $token = (string) Str::uuid();
            $request->session()->put('lumex_csrf_token', $token);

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

        return $response;
    }
}
