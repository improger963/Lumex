<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Assigns a stable request identifier to every request and builds the
 * shared request context.
 *
 * The id is echoed through the X-Request-Id response header (exposed via
 * CORS), correlated with every log line of the request through the shared
 * log context, and reused by the exception renderer in error bodies.
 *
 * Actor identity is only ever taken from the server-side authenticated
 * user (never from client headers or payloads); secrets are excluded and
 * App\Support\LogRedactor guards the remaining sensitive keys.
 */
class AssignRequestId
{
    public const HEADER = 'X-Request-Id';

    public const ATTRIBUTE = 'lumex_request_id';

    public function handle(Request $request, Closure $next): Response
    {
        $startedAt = microtime(true);

        $requestId = (string) Str::uuid();
        $request->attributes->set(self::ATTRIBUTE, $requestId);

        Log::shareContext([
            'request_id' => $requestId,
            'method' => $request->method(),
            'path' => '/'.ltrim($request->path(), '/'),
            'locale' => $request->getLocale(),
        ]);

        /** @var Response $response */
        $response = $next($request);

        // The session (and therefore the guard) only exists after the
        // routed stack has run, so the actor is read on the way out.
        if (($user = $request->user()) !== null) {
            Log::shareContext(['actor_id' => (string) $user->getAuthIdentifier()]);
        }

        $durationMs = (int) round((microtime(true) - $startedAt) * 1000);

        $response->headers->set(self::HEADER, $requestId);

        if ($request->is('api/*')) {
            Log::info('api.request', [
                'status' => $response->getStatusCode(),
                'duration_ms' => $durationMs,
            ]);
        }

        return $response;
    }
}
