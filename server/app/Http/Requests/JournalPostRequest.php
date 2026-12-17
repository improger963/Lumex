<?php

namespace App\Http\Requests;

use App\Enums\PostingDirection;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Operator-authored manual journal posting (Backend V8 §32 / §61). Only the
 * human-authorized source domains are accepted here — commerce postings
 * (order/payment/…) are originated by their own engines, never through this
 * endpoint (§06). The entry must carry at least two lines and the FinanceEngine
 * enforces the balance (§09) / period (§34) / postability (§08) invariants; this
 * request only guarantees well-shaped, existing references.
 */
final class JournalPostRequest extends FormRequest
{
    /** @var list<string> */
    private const SOURCE_DOMAINS = ['manual', 'adjustment', 'opening'];

    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'sourceDomain' => ['sometimes', Rule::in(self::SOURCE_DOMAINS)],
            'description' => ['sometimes', 'nullable', 'string', 'max:255'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'postedAt' => ['sometimes', 'nullable', 'date'],
            'idempotencyKey' => ['sometimes', 'string', 'max:120'],
            'lines' => ['required', 'array', 'min:2'],
            'lines.*.accountId' => ['required', 'integer', Rule::exists('chart_of_accounts', 'id')],
            'lines.*.direction' => ['required', Rule::enum(PostingDirection::class)],
            'lines.*.amountMinor' => ['required', 'integer', 'min:1'],
            'lines.*.financialAccountId' => ['sometimes', 'nullable', 'integer', Rule::exists('financial_accounts', 'id')],
            'lines.*.memo' => ['sometimes', 'nullable', 'string', 'max:255'],
        ];
    }

    /** The idempotency token: client-supplied or a fresh server UUID (§10). */
    public function sourceEventId(): string
    {
        $key = trim((string) $this->input('idempotencyKey', ''));

        return $key !== '' ? 'manual:'.$key : 'manual:'.(string) Str::uuid();
    }
}
