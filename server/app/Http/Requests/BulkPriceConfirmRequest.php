<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Bulk price confirmation (Backend V5 §30 / §29).
 *
 * The operation id is a route parameter; confirmation carries no price data — it
 * only authorises applying the frozen previewed set. An optional idempotency key
 * makes confirm replays safe (§33); a note records why the batch was approved.
 */
final class BulkPriceConfirmRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('bulkPrices') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'idempotencyKey' => ['nullable', 'string', 'max:120', 'regex:/^[A-Za-z0-9._\-:]+$/'],
            'reason' => ['nullable', 'string', 'max:200'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();

        return array_filter([
            'idempotency_key' => $v['idempotencyKey'] ?? null,
            'reason' => $v['reason'] ?? null,
        ], static fn ($value): bool => $value !== null);
    }
}
