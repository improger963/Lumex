<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * Raised by {@see \App\Services\Import\TabAmFetchGuard} when a source fetch is
 * unsafe, disallowed or returns an unexpected structure. It always carries a
 * human-readable reason that the queue job stores on the import summary so the
 * operator sees WHY ingestion stopped instead of a silent empty preview.
 *
 * `kind` ∈ unsafe | robots | unexpected so callers can distinguish a security
 * refusal (never retried) from a structural/transport surprise.
 */
final class TabAmFetchException extends RuntimeException
{
    private function __construct(private readonly string $kind, string $message)
    {
        parent::__construct($message);
    }

    public static function unsafe(string $reason): self
    {
        return new self('unsafe', $reason);
    }

    public static function robotsBlocked(string $reason): self
    {
        return new self('robots', $reason);
    }

    public static function unexpected(string $reason): self
    {
        return new self('unexpected', $reason);
    }

    public function kind(): string
    {
        return $this->kind;
    }
}
