<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/**
 * The single durable reconciliation/enrichment pipeline state row (id = 1).
 *
 * One row, one source of truth: the queued walker, the control verbs and the admin
 * readout all read and write this same record, so counters survive worker restarts
 * and a cancel flag is honoured on the very next chunk. `state` carries:
 * running, cancelled, phase (listing|enrich|idle), pages_total/pages_done,
 * urls_resolved/ambiguous, enriched/enrich_failed, last_error, updated cursor.
 */
class TabamReconcileProgress extends Model
{
    protected $table = 'tabam_reconcile_progress';

    public $timestamps = false;

    protected $fillable = ['id', 'state', 'updated_at'];

    protected function casts(): array
    {
        return [
            'state' => 'array',
            'updated_at' => 'datetime',
        ];
    }

    public static function current(): array
    {
        return (array) (static::query()->find(1)?->state ?? []);
    }

    /**
     * Read-modify-write one durable state layer. The walk passes only its own keys;
     * cooperative flags set by a control verb between chunks are preserved.
     *
     * @param  array<string, mixed>  $patch
     * @return array<string, mixed>
     */
    public static function patch(array $patch): array
    {
        return DB::transaction(function () use ($patch): array {
            $row = static::query()->lockForUpdate()->findOrNew(1);
            $row->id = 1;
            $state = array_replace((array) ($row->state ?? []), $patch);
            $row->state = $state;
            $row->updated_at = now();
            $row->save();

            return $state;
        });
    }
}
