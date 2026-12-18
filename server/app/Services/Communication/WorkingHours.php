<?php

namespace App\Services\Communication;

use Illuminate\Support\Carbon;

/**
 * Store business hours, in the store's own timezone (V9 §3).
 *
 * Mirrors isWithinWorkingHours() in client/src/lib/notifications.ts: same default
 * window (09:00–19:00), same working days (Mon–Sat), same day numbering (Sunday = 0,
 * matching JavaScript's Date.getDay()) so the chat widget's "we are offline" banner
 * and the server's auto-reply can never disagree.
 *
 * The window is half-open — [start, end) — because a message at 19:00:00 is outside
 * business hours, exactly as the client computes it. Values come from
 * config/lumex.php, not from a settings row, so there is one authoritative knob per
 * deployment and no second store of truth to sync.
 */
final class WorkingHours
{
    /**
     * @return array{start: string, end: string, work_days: list<int>, timezone: string}
     */
    public function config(): array
    {
        /** @var array{start?: string, end?: string, work_days?: list<int>, timezone?: string} $cfg */
        $cfg = (array) config('lumex.communication.business_hours', []);

        return [
            'start' => (string) ($cfg['start'] ?? '09:00'),
            'end' => (string) ($cfg['end'] ?? '19:00'),
            'work_days' => array_values(array_map(intval(...), (array) ($cfg['work_days'] ?? [1, 2, 3, 4, 5, 6]))),
            'timezone' => (string) ($cfg['timezone'] ?? 'Asia/Yerevan'),
        ];
    }

    public function isWithin(?Carbon $at = null): bool
    {
        $cfg = $this->config();
        $now = ($at ?? Carbon::now())->timezone($cfg['timezone']);

        if (! in_array((int) $now->dayOfWeek, $cfg['work_days'], true)) {
            return false;
        }

        $start = $this->minutes($cfg['start'], 9 * 60);
        $end = $this->minutes($cfg['end'], 19 * 60);
        $current = ((int) $now->format('H')) * 60 + (int) $now->format('i');

        return $current >= $start && $current < $end;
    }

    /** A malformed HH:MM falls back to the documented default, never to "always open". */
    private function minutes(string $hhmm, int $fallback): int
    {
        if (! preg_match('/^(\d{1,2}):(\d{2})$/', trim($hhmm), $m)) {
            return $fallback;
        }

        $h = (int) $m[1];
        $i = (int) $m[2];

        return ($h > 23 || $i > 59) ? $fallback : $h * 60 + $i;
    }
}
