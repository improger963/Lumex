<?php

namespace App\Enums;

/**
 * Who authored a chat message (V9 §3) — mirrors ChatMessageSender.
 *
 * `system` is the out-of-hours / acknowledgement auto-reply. It is a distinct
 * sender because the unread counters and the auto-reply cooldown both key on it:
 * an auto-reply must not look like a human answer, and it must not be re-sent on
 * every follow-up message.
 */
enum ChatSenderRole: string
{
    case Visitor = 'visitor';
    case Admin = 'admin';
    case System = 'system';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
