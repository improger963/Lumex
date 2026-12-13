<?php

namespace App\Exceptions;

use Exception;

/**
 * Base exception for machine-readable API errors.
 *
 * Every domain failure that should surface a stable error code to the
 * frontend extends this class. The renderer converts it into the shared
 * error contract: { statusCode, code, message, details, requestId }.
 */
class ApiException extends Exception
{
    /**
     * @param  array<string, mixed>  $details
     */
    public function __construct(
        public readonly int $statusCode,
        public readonly string $errorCode,
        string $message = '',
        public readonly array $details = [],
    ) {
        parent::__construct($message !== '' ? $message : $errorCode);
    }
}
