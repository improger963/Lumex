<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Rejects oversized request bodies before they are parsed.
 *
 * The limit is configured through LUMEX_MAX_REQUEST_BYTES (default 1 MiB).
 * File uploads will use dedicated multipart endpoints with their own limits.
 */
class LimitRequestSize
{
    public function handle(Request $request, Closure $next): Response
    {
        $max = (int) config('lumex.max_request_bytes', 1_048_576);
        $length = (int) $request->server(
            'CONTENT_LENGTH',
            (string) $request->headers->get('Content-Length', '0'),
        );

        if ($length > $max) {
            throw new ApiException(
                statusCode: 413,
                errorCode: 'PAYLOAD_TOO_LARGE',
                message: 'Request body exceeds the accepted size limit.',
            );
        }

        return $next($request);
    }
}
