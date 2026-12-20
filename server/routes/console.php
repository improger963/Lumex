<?php

use App\Jobs\ExpireCartsAndCheckouts;
use App\Jobs\ExpireCouponReservations;
use App\Jobs\ExpireInventoryReservations;
use Illuminate\Support\Facades\Schedule;

/*
|--------------------------------------------------------------------------
| Scheduled operations
|--------------------------------------------------------------------------
|
| Foundation phase: only real, safe maintenance is scheduled. Business
| schedules (promotion activation/expiration, inventory reservation
| expiry, offer rotation, notification processing) are registered here in
| Backend V2 once their operations exist — never fake placeholders.
|
*/

// Prune expired scratch files from the private tmp disk.
Schedule::command('lumex:prune-temp')->dailyAt('03:30')->withoutOverlapping();

// Release fenced units from timed-out reservations (V4 §10). The job is
// queued and the action idempotent per reservation, so overlapping or
// retried runs never double-release.
Schedule::job(new ExpireInventoryReservations)->everyFiveMinutes()->withoutOverlapping();

// Materialise the expired status on lapsed coupon holds (V5 §19). Purely
// bookkeeping — validation already ignores holds past their expires_at.
Schedule::job(new ExpireCouponReservations)->everyFiveMinutes()->withoutOverlapping();

// Materialise the expired status on lapsed carts and checkout sessions (V6
// §04/§11). Bookkeeping only — the engines already refuse stale rows lazily,
// and nothing expiring here fences stock, so the sweep is safe to overlap.
Schedule::job(new ExpireCartsAndCheckouts)->everyFifteenMinutes()->withoutOverlapping();

// Expire lapsed payment intents (V7 §17). Scheduler-driven expiry only —
// committed inventory reservations are untouched here; late successful
// payments surface through reconciliation/refund obligations (§17). The
// engine skips terminal intents, so overlapping runs never double-expire.
Schedule::command('payments:expire-intents')->everyFiveMinutes()->withoutOverlapping();

// Resolve durable financial posting intents (V8.2 §04). Resilience net for the
// after-commit posting job: re-claims due pending intents and lease-expired
// in-flight ones so a committed domain event is never left unposted. Idempotent
// per source event (the FinanceEngine receipt), so overlapping runs are safe.
Schedule::command('finance:process-postings')->everyFiveMinutes()->withoutOverlapping();

// Resolve durable receivable integration intents (audit F35). Resilience net for
// the after-commit payment-capture bookkeeping job: re-claims due pending intents
// and lease-expired in-flight ones so a committed capture is never left unbooked
// against the customer advance pool. Idempotent per payment transaction, so
// overlapping runs never double-book.
Schedule::command('finance:process-receivable-integrations')->everyFiveMinutes()->withoutOverlapping();

// Deliver stranded outbox messages (V9 §3). Enqueue already dispatches the delivery
// job; this pass only re-hands rows whose lease elapsed, and Outbox::deliver() claims
// a row atomically, so an overlapping run sends nothing twice and never touches a
// `sent` or parked `failed` row.
Schedule::command('lumex:deliver-outbox')->everyFiveMinutes()->withoutOverlapping();

// Telegram Business Notification Center — the daily commercial summary (§7).
// Business-timezone scheduled (Asia/Yerevan by default) at the configured time;
// the summary itself is idempotent per recipient per day, so an overlapping or
// manually re-run schedule never double-delivers.
Schedule::command('lumex:telegram-daily-summary')
    ->dailyAt((string) config('lumex.communication.telegram.summary.time', '09:00'))
    ->timezone((string) config('lumex.communication.telegram.summary.timezone', 'Asia/Yerevan'))
    ->withoutOverlapping();

// Stock transition alerts (§2). Transition-based + throttled, so the cadence
// only decides detection latency — repeated sweeps never repeat a message.
Schedule::command('lumex:telegram-stock-alerts')->everyThirtyMinutes()->withoutOverlapping();

// Supplier payment deadline sweep (§2). One alert per payable per due date,
// so a daily run is enough; the horizon is configured in lumex.php.
Schedule::command('lumex:telegram-supplier-due')
    ->dailyAt('08:30')
    ->timezone((string) config('lumex.communication.telegram.summary.timezone', 'Asia/Yerevan'))
    ->withoutOverlapping();
