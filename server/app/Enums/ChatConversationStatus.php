<?php

namespace App\Enums;

/**
 * Live-chat thread state (V9 §3) — mirrors ChatConversationStatus in
 * client/src/services/types.ts. Two states only, deliberately: the inbox needs
 * "does somebody still owe this person an answer", not a workflow.
 *
 * A closed thread that receives a new visitor message reopens (the visitor never
 * has to know they talked to a closed queue), which is why reopen is an operation
 * on the engine rather than a third status a client could invent.
 */
enum ChatConversationStatus: string
{
    case Open = 'open';
    case Closed = 'closed';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }
}
