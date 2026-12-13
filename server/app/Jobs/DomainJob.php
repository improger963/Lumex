<?php

namespace App\Jobs;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Base class for asynchronous domain jobs.
 *
 * Conventions (see docs/backend/ARCHITECTURE.md):
 * - Jobs dispatch only after the surrounding DB transaction commits.
 * - Jobs must be idempotent: re-running a job with the same payload must
 *   not duplicate business effects (use operation ids / unique keys).
 * - Route jobs to a named queue: notifications, default, imports, media.
 * - Retry policy: 3 tries with 10/30/60s backoff (see the queue
 *   conventions in docs/backend/ARCHITECTURE.md).
 */
abstract class DomainJob implements ShouldQueueAfterCommit
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [10, 30, 60];

    public int $timeout = 60;
}
