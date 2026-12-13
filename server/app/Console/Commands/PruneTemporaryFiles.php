<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

/**
 * Prunes expired files from the private tmp disk.
 *
 * Real maintenance only — no business side effects. Scheduled daily with
 * overlap protection (routes/console.php).
 */
class PruneTemporaryFiles extends Command
{
    protected $signature = 'lumex:prune-temp';

    protected $description = 'Delete temporary files older than the configured TTL';

    public function handle(): int
    {
        $ttlHours = (int) config('lumex.temp_file_ttl_hours', 24);
        $cutoff = now()->subHours($ttlHours)->getTimestamp();
        $disk = Storage::disk('tmp');
        $deleted = 0;

        foreach ($disk->allFiles() as $file) {
            if ($disk->lastModified($file) < $cutoff) {
                $disk->delete($file);
                $deleted++;
            }
        }

        $this->info("Pruned {$deleted} temporary file(s) older than {$ttlHours}h.");

        return self::SUCCESS;
    }
}
