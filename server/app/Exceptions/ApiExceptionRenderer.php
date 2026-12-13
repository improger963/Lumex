<?php

namespace App\Exceptions;

use App\Http\Middleware\AssignRequestId;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

/**
 * Centralized API exception rendering.
 *
 * Every /api/* failure is converted into the shared frontend error contract
 * (client/src/services/http/client.ts):
 *
 *   { statusCode, code, message, details?, requestId }
 *
 * Stack traces, SQL errors and infrastructure details are NEVER included in
 * the response body; they go to the log with the same request id instead.
 */
class ApiExceptionRenderer
{
    public static function render(Throwable $e, Request $request): JsonResponse
    {
        [$status, $code, $message, $details] = self::classify($e);

        $body = [
            'statusCode' => $status,
            'code' => $code,
            'message' => $message,
        ];

        if ($details !== []) {
            $body['details'] = $details;
        }

        $body['requestId'] = (string) $request->attributes->get(AssignRequestId::ATTRIBUTE, '');

        return response()->json($body, $status);
    }

    /**
     * @return array{0: int, 1: string, 2: string, 3: array<string, mixed>}
     */
    private static function classify(Throwable $e): array
    {
        if ($e instanceof ApiException) {
            return [$e->statusCode, $e->errorCode, $e->getMessage(), $e->details];
        }

        if ($e instanceof ValidationException) {
            return [422, 'VALIDATION_ERROR', 'The given data was invalid.', ['errors' => $e->errors()]];
        }

        if ($e instanceof AuthenticationException) {
            return [401, 'UNAUTHENTICATED', 'Authentication required.', []];
        }

        if ($e instanceof AuthorizationException) {
            return [403, 'FORBIDDEN', 'This action is unauthorized.', []];
        }

        if ($e instanceof ModelNotFoundException || $e instanceof NotFoundHttpException) {
            return [404, 'NOT_FOUND', 'The requested resource was not found.', []];
        }

        if ($e instanceof TokenMismatchException) {
            return [419, 'CSRF_TOKEN_MISMATCH', 'CSRF token missing or invalid.', []];
        }

        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();

            return [$status, self::codeForStatus($status), $e->getMessage() !== '' ? $e->getMessage() : 'Request failed.', []];
        }

        // Unknown failures: log the full exception, answer generically.
        report($e);

        return [500, 'INTERNAL_ERROR', 'An unexpected error occurred.', []];
    }

    private static function codeForStatus(int $status): string
    {
        return match ($status) {
            400 => 'BAD_REQUEST',
            401 => 'UNAUTHENTICATED',
            403 => 'FORBIDDEN',
            404 => 'NOT_FOUND',
            405 => 'METHOD_NOT_ALLOWED',
            409 => 'CONFLICT',
            413 => 'PAYLOAD_TOO_LARGE',
            419 => 'CSRF_TOKEN_MISMATCH',
            422 => 'VALIDATION_ERROR',
            429 => 'RATE_LIMITED',
            503 => 'SERVICE_UNAVAILABLE',
            default => 'INTERNAL_ERROR',
        };
    }
}
