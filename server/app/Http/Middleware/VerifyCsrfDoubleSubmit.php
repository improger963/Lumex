<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * CSRF double-submit verification for cookie-authenticated SPA mutations.
 *
 * The readable `lumex_csrf` cookie must be echoed through `x-csrf-token`.
 * Registered as the `csrf.double` alias; Backend V2 auth routes opt into it.
 *
 * It compares against the same authority as the framework: `Session::token()`,
 * which is exactly what IssueCsrfCookie puts in that cookie. A second, parallel
 * token would have to be kept in sync with every session rotation by hand, and
 * the first route to forget would reject real browsers. This guard exists to make
 * the requirement explicit per route (and to answer with the API error contract
 * instead of the framework's), not to invent a second secret.
 */
class VerifyCsrfDoubleSubmit
{
    private const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

    public function handle(Request $request, Closure $next): Response
    {
        if (in_array($request->method(), self::SAFE_METHODS, true)) {
            return $next($request);
        }

        $headerName = (string) config('lumex.csrf.header', 'x-csrf-token');
        $headerToken = (string) $request->headers->get($headerName, '');
        $sessionToken = $request->hasSession() ? (string) $request->session()->token() : '';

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
