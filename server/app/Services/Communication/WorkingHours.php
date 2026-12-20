<?php

namespace App\Services\Communication;

use App\Services\Settings\StoreSettingsService;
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
 * business hours, exactly as the client computes it.
 *
 * BUG-011: the authoritative schedule is the admin-editable `communication.businessHours`
 * block in the store settings document — the same one the storefront hours text is
 * generated from and the chat widget reads, so there is exactly one schedule per
 * deployment. `config/lumex.php` (env knobs) remains the fallback for a broken or
 * unreachable settings row, keeping the documented defaults.
 */
final class WorkingHours
{
    /**
     * @return array{start: string, end: string, work_days: list<int>, timezone: string}
     */
    public function config(): array
    {
        $fromSettings = $this->scheduleFromSettings();
        if ($fromSettings !== null) {
            return $fromSettings;
        }

        /** @var array{start?: string, end?: string, work_days?: list<int>, timezone?: string} $cfg */
        $cfg = (array) config('lumex.communication.business_hours', []);

        return [
            'start' => (string) ($cfg['start'] ?? '09:00'),
            'end' => (string) ($cfg['end'] ?? '19:00'),
            'work_days' => array_values(array_map(intval(...), (array) ($cfg['work_days'] ?? [1, 2, 3, 4, 5, 6]))),
            'timezone' => (string) ($cfg['timezone'] ?? 'Asia/Yerevan'),
        ];
    }

    /**
     * Reads the owner's schedule out of the settings document. A malformed or
     * absent schedule resolves to null (config fallback) rather than a half-open
     * window: chat availability must never silently widen because a field was
     * typed wrong.
     *
     * @return array{start: string, end: string, work_days: list<int>, timezone: string}|null
     */
    private function scheduleFromSettings(): ?array
    {
        try {
            $doc = app(StoreSettingsService::class)->document();
        } catch (\Throwable) {
            // No database (failing worker, test slice without the row): keep
            // serving the deployment defaults instead of failing the request.
            return null;
        }

        $schedule = $doc['communication']['businessHours'] ?? null;
        if (! is_array($schedule)) {
            return null;
        }

        $timePattern = '/^([01]?\d|2[0-3]):[0-5]\d$/';
        $start = trim((string) ($schedule['start'] ?? ''));
        $end = trim((string) ($schedule['end'] ?? ''));
        if (! preg_match($timePattern, $start) || ! preg_match($timePattern, $end)) {
            return null;
        }

        $workDays = [];
        foreach ((array) ($schedule['workDays'] ?? []) as $day) {
            if (! is_numeric($day)) {
                continue;
            }
            $day = (int) $day;
            if ($day >= 0 && $day <= 6) {
                $workDays[$day] = true;
            }
        }
        $workDays = array_keys($workDays);
        sort($workDays);
        if ($workDays === []) {
            return null;
        }

        $timezone = trim((string) ($schedule['timezone'] ?? ''));
        if ($timezone === '') {
            return null;
        }
        try {
            new \DateTimeZone($timezone);
        } catch (\Throwable) {
            return null;
        }

        return [
            'start' => $start,
            'end' => $end,
            'work_days' => $workDays,
            'timezone' => $timezone,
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
