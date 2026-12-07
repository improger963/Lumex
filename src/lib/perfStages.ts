/**
 * Startup stage marks (Workstream 08 §01/§13).
 *
 * The storefront cannot paint its data-dependent content until IndexedDB is
 * seeded and the bootstrap queries resolve, so the startup critical path has to
 * be attributed per stage rather than guessed from a single LCP number. These
 * marks are no-ops when the User Timing API is unavailable and cost one
 * `performance.mark()` call each, so they stay in the production build: the
 * measurement harness (`scripts/qa-startup.mjs`) and the Browser devtools read
 * the same timeline.
 */
export type StartupStage =
  | 'seed:start'
  | 'seed:end'
  | 'gate:open'
  | 'route:chunk'
  | 'route:mount';

const PREFIX = 'lumex-startup:';

export function markStage(stage: StartupStage): void {
  if (typeof performance === 'undefined' || typeof performance.mark !== 'function') {
    return;
  }
  try {
    performance.mark(`${PREFIX}${stage}`);
  } catch {
    // A duplicate mark name or a detached document is not worth a crash.
  }
}

/**
 * Reads the recorded stage offsets (ms since navigation start). Harness-only.
 *
 * `ensureSeeded()` is re-entered by every query that follows the first one, so
 * the same mark can be recorded several times; only the FIRST occurrence of a
 * stage describes the startup path and is what this returns.
 */
export function readStartupStages(): Record<string, number> {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return {};
  }
  const stages: Record<string, number> = {};
  for (const entry of performance.getEntriesByType('mark')) {
    if (!entry.name.startsWith(PREFIX)) continue;
    const stage = entry.name.slice(PREFIX.length);
    if (stages[stage] !== undefined) continue;
    stages[stage] = Math.round(entry.startTime);
  }
  return stages;
}
