<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * V7 Return inspection (§36): condition, packaging, missing parts, damage, result.
 * Inspection records the employee's assessment of each returned item. Items result
 * is a JSON array of per-item findings: condition (good/fair/poor), packaging state,
 * damage description, missing components, inspection result (pass/fail). Overall notes
 * carry summary observations. No auto-disposition occurs here.
 */
class ReturnInspection extends Model
{
    protected $table = 'return_inspections';

    protected $fillable = [
        'uuid', 'return_request_id', 'inspected_by_id', 'inspected_at',
        'items_result', 'overall_notes',
    ];

    protected function casts(): array
    {
        return [
            'inspected_at' => 'datetime',
            'items_result' => 'array',
            'overall_notes' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $inspection): void {
            $inspection->uuid ??= (string) Str::uuid();
        });
    }

    /** @return BelongsTo<ReturnRequest> */
    public function request(): BelongsTo
    {
        return $this->belongsTo(ReturnRequest::class, 'return_request_id');
    }

    /** @return BelongsTo<User> */
    public function inspectedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'inspected_by_id');
    }
}
