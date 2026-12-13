<?php

namespace App\Support;

use Monolog\LogRecord;

/**
 * Monolog processor that redacts sensitive values from log context before
 * they reach any handler. Passwords, tokens, secrets and authorization
 * headers must never appear in plaintext logs.
 */
class LogRedactor
{
    private const SENSITIVE_KEYS = [
        'password',
        'password_confirmation',
        'current_password',
        'new_password',
        'token',
        'access_token',
        'refresh_token',
        'csrf_token',
        'secret',
        'app_key',
        'authorization',
        'cookie',
        'set-cookie',
        'api_key',
        'private_key',
        'credit_card',
        'card_number',
        'cvv',
    ];

    public function __invoke(LogRecord $record): LogRecord
    {
        if ($record->context === []) {
            return $record;
        }

        return $record->with(context: $this->redact($record->context));
    }

    /**
     * @param  array<array-key, mixed>  $context
     * @return array<array-key, mixed>
     */
    private function redact(array $context): array
    {
        foreach ($context as $key => $value) {
            if (is_string($key) && in_array(strtolower($key), self::SENSITIVE_KEYS, true)) {
                $context[$key] = '[REDACTED]';

                continue;
            }

            if (is_array($value)) {
                $context[$key] = $this->redact($value);
            }
        }

        return $context;
    }
}
