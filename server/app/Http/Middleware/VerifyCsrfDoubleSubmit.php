<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * CSRF double-submit verification for cookie-authenticated SPA mutations.
 *
 * The readable `lumex_csrf` cookie must be echoed through `x-csrf-token`
 * and match the token stored in the session. Registered as the
 * `csrf.double` alias; Backend V2 auth routes opt into it. Laravel's own
 * session CSRF protection remains intact for stateful Sanctum requests.
 */
class VerifyCsrfDoubleSubmit
{
    private const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

    public function handle(Request $request, Closure $next): Response
    {
        if (in_array($request->method(), self::SAFE_METHODS, true)) {
            return $next($request);
        }

        $cookieName = (string) config('lumex.csrf.cookie', 'lumex_csrf');
        $headerName = (string) config('lumex.csrf.header', 'x-csrf-token');

        $headerToken = (string) $request->headers->get($headerName, '');
        $sessionToken = $request->hasSession()
            ? (string) $request->session()->get('lumex_csrf_token', '')
            : '';

        if ($headerToken === '' || $sessionToken === '' || ! hash_equals($sessionToken, $headerToken)) {
            throw new ApiException(
                statusCode: 419,
                errorCode: 'CSRF_TOKEN_MISMATCH',
                message: 'CSRF token missing or invalid.',
            );
        }

        return $next($request);
    }
}
