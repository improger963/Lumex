<?php

namespace App\Jobs;

use App\Services\Import\TabAmReconcileService;

/**
 * One bounded chunk of the staging reconciliation/enrichment walk.
 *
 * Runs on the `imports` queue like every other import job. Chunks are short
 * (a handful of guarded fetches) and the durable progress row carries the
 * cursors, so a retry after a crash continues exactly where the walk stopped.
 * Only one unprocessed chunk exists at a time — the chunk re-dispatches itself
 * while work remains — so the single queue worker never interleaves two walks.
 * No catalog write ever happens here.
 */
final class TabAmReconcileBatch extends DomainJob
{
    public int $timeout = 180; // bounded fetches + guard delay within one chunk

    public function __construct()
    {
        $this->onQueue('imports');
    }

    public function handle(TabAmReconcileService $reconcile): void
    {
        $reconcile->runChunk();
    }
}
