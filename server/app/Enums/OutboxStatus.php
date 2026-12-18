<?php

namespace App\Enums;

/**
 * Outbox delivery state (V9 §3) — mirrors OutboxStatus.
 *
 * `sent` is a CLAIM about the outside world, so the transition queued → sent is
 * only ever written from the transport's own success response. Nothing that has
 * not been handed to a mailer or SMS gateway may be recorded as sent, and an
 * unconfigured transport is a FAILURE, not a silent success (§3: "do not
 * simulate successful external delivery").
 */
enum OutboxStatus: string
{
    case Queued = 'queued';
    case Sent = 'sent';
    case Failed = 'failed';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
