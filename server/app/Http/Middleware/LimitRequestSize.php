<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Rejects oversized request bodies before they are parsed.
 *
 * The JSON limit is configured through LUMEX_MAX_REQUEST_BYTES (default 1 MiB).
 * Multipart uploads are measured against LUMEX_MAX_UPLOAD_BYTES instead (default
 * 16 MiB), which is what this middleware's original note anticipated: "file
 * uploads will use dedicated multipart endpoints with their own limits". Without
 * that split, an image over 1 MiB was rejected here and never reached the upload
 * endpoint's own `max:` rule -- so both caps are enforced, each on the request it
 * describes. PHP's post_max_size remains the hard outer bound.
 */
class LimitRequestSize
{
    public function handle(Request $request, Closure $next): Response
    {
        $multipart = str_starts_with(
            strtolower((string) $request->header('Content-Type')),
            'multipart/form-data',
        );

        $max = $multipart
            ? (int) config('lumex.max_upload_bytes', 16_777_216)
            : (int) config('lumex.max_request_bytes', 1_048_576);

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
