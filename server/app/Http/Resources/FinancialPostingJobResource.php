<?php

namespace App\Http\Resources;

use App\Models\FinancialPostingJob;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Durable posting-intent projection (Backend V8.2 §42). Read-only telemetry that
 * tells an operator what the ledger is still waiting for. A compact row lists the
 * intent and its retry state; the detail view links the resolved journal entry and
 * the failure trail. Money lives only in the payload as exact minor units (§5); no
 * balances are implied here — the posted {@see FinancialJournalEntryResource} is
 * the authoritative record.
 *
 * @mixin FinancialPostingJob
 */
final class FinancialPostingJobResource extends JsonResource
{
    public function __construct(
        FinancialPostingJob $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var FinancialPostingJob $j */
        $j = $this->resource;
        $payload = is_array($j->payload) ? $j->payload : [];

        $row = [
            'id' => (string) $j->id,
            'uuid' => $j->uuid,
            'sourceDomain' => $j->source_domain?->value,
            'sourceDomainLabel' => $j->source_domain?->label(),
            'postingType' => $j->posting_type?->value,
            'postingTypeLabel' => $j->posting_type?->label(),
            'sourceEventId' => $j->source_event_id,
            'sourceRecordType' => $j->source_record_type,
            'sourceRecordId' => $j->source_record_id,
            'status' => $j->status?->value,
            'statusLabel' => $j->status?->label(),
            'attempts' => (int) $j->attempts,
            'amountMinor' => isset($payload['amount_minor']) ? (int) $payload['amount_minor'] : null,
            'currency' => isset($payload['currency']) ? (string) $payload['currency'] : null,
            'orderId' => isset($payload['order_id']) ? (int) $payload['order_id'] : null,
            'journalEntryId' => $j->journal_entry_id !== null ? (string) $j->journal_entry_id : null,
            'availableAt' => $j->available_at?->toIso8601String(),
            'processedAt' => $j->processed_at?->toIso8601String(),
            'version' => (int) $j->version,
        ];

        if ($this->detail) {
            $row['lastError'] = $j->last_error;
            $row['actorId'] = $j->actor_id !== null ? (string) $j->actor_id : null;
            $row['payload'] = $payload;
            $row['createdAt'] = $j->created_at?->toIso8601String();
            $row['updatedAt'] = $j->updated_at?->toIso8601String();
        }

        return $row;
    }
}
