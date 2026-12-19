<?php

namespace App\Exceptions;

use App\Http\Middleware\AssignRequestId;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Support\Facades\Lang;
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
            return [422, 'VALIDATION_ERROR', self::message('VALIDATION_ERROR', 'The given data was invalid.', $e->getMessage()), ['errors' => $e->errors()]];
        }

        if ($e instanceof AuthenticationException) {
            return [401, 'UNAUTHENTICATED', self::message('UNAUTHENTICATED', 'Authentication required.'), []];
        }

        if ($e instanceof AuthorizationException) {
            return [403, 'FORBIDDEN', self::message('FORBIDDEN', 'This action is unauthorized.'), []];
        }

        if ($e instanceof ModelNotFoundException || $e instanceof NotFoundHttpException) {
            return [404, 'NOT_FOUND', self::message('NOT_FOUND', 'The requested resource was not found.'), []];
        }

        if ($e instanceof TokenMismatchException) {
            return [419, 'CSRF_TOKEN_MISMATCH', self::message('CSRF_TOKEN_MISMATCH', 'CSRF token missing or invalid.'), []];
        }

        // Lost race on a UNIQUE index (two operators claiming the same slug/SKU at the
        // same instant). The Actions pre-check archived rows first, so this is rare —
        // but it must surface as a conflict, never as a 500 carrying SQL details.
        if ($e instanceof UniqueConstraintViolationException) {
            report($e);

            return [409, 'CONFLICT', self::message('CONFLICT', 'That identifier is already taken.'), []];
        }

        if ($e instanceof HttpExceptionInterface) {
            $status = $e->getStatusCode();
            $code = self::codeForStatus($status);

            // Exception-provided messages win (e.g. explicit abort() reasons);
            // otherwise the catalog entry for the current request locale.
            $message = $e->getMessage() !== ''
                ? $e->getMessage()
                : self::message($code, 'Request failed.');

            return [$status, $code, $message, []];
        }

        // Unknown failures: log the full exception, answer generically.
        report($e);

        return [500, 'INTERNAL_ERROR', self::message('INTERNAL_ERROR', 'An unexpected error occurred.'), []];
    }

    /**
     * Localized backend system message for a stable error code.
     *
     * The machine-readable `code` is the contract and never changes; the
     * human-readable message follows the request locale (hy/ru/en, see the
     * lang API catalogs). Frontend presentation copy stays independent.
     */
    private static function message(string $code, string $fallback, string $provided = ''): string
    {
        if ($provided !== '') {
            return $provided;
        }

        $translated = Lang::has("api.errors.{$code}") ? __("api.errors.{$code}") : $fallback;

        return $translated;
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
