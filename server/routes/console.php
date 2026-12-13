<?php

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
