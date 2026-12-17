<?php

namespace App\Http\Resources;

use App\Models\FinancialPeriod;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Financial-period projection (Backend V8 §34 / §61). Business dates are inclusive
 * (Asia/Yerevan semantics); closed/reopened instants are UTC. The current entry
 * count is only computed on the detail projection to keep list pages cheap.
 *
 * @mixin FinancialPeriod
 */
final class FinancialPeriodResource extends JsonResource
{
    public function __construct(
        FinancialPeriod $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var FinancialPeriod $p */
        $p = $this->resource;

        $row = [
            'id' => (string) $p->id,
            'uuid' => $p->uuid,
            'code' => $p->code,
            'name' => $p->name,
            'startsAt' => $p->starts_at?->format('Y-m-d'),
            'endsAt' => $p->ends_at?->format('Y-m-d'),
            'status' => $p->status?->value,
            'statusLabel' => $p->status?->label(),
            'acceptsPostings' => (bool) $p->acceptsPostings(),
            'closedAt' => $p->closed_at?->toIso8601String(),
            'reopenedAt' => $p->reopened_at?->toIso8601String(),
            'version' => (int) $p->version,
        ];

        if ($this->detail) {
            $row['notes'] = $p->notes;
            $row['entryCount'] = $p->entries()->count();
            $row['postedDebitMinor'] = (int) $p->entries()->where('status', 'posted')->sum('total_debit_minor');
        }

        return $row;
    }
}
