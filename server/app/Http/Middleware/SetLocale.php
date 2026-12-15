<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Resolves the request locale for API responses and validation messages.
 *
 * Only the supported LUMEX locales are honoured (hy primary, ru secondary).
 * Resolution order:
 *   1. ?locale= query parameter (allowlisted),
 *   2. the authenticated user's preferred locale (Backend V2 hook),
 *   3. the Accept-Language header,
 *   4. the application default.
 *
 * Administrators author content in hy/ru; localized payloads keep stable
 * machine-readable codes so presentation stays a frontend concern
 * (docs/backend/ARCHITECTURE.md §Localization).
 */
class SetLocale
{
    public function handle(Request $request, Closure $next): Response
    {
        $supported = (array) config('lumex.locales', ['hy', 'ru']);

        // Raw attribute read: the users.locale column only lands with the
        // auth module (Backend V2), and strict Eloquent forbids reading
        // missing attributes through magic accessors.
        $userLocale = $request->user()?->getAttributes()['locale'] ?? null;

        $candidate = $request->query('locale')
            ?? $userLocale
            ?? $request->getPreferredLanguage($supported);

        app()->setLocale(
            in_array($candidate, $supported, true)
                ? $candidate
                : (string) config('lumex.default_locale', $supported[0]),
        );

        return $next($request);
    }
}
