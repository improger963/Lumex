<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Execute an approved refund obligation (Backend V7 §40). Execution is explicit
 * and authoritative; provider refunds and manual cash/bank never blur into one
 * path. The Action writes the ledger entry only on confirmed success.
 */
final class ExecuteRefundRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Money gate is decided by RefundPolicy::execute (returns.refund).
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'executionMethod' => ['required', 'string', 'in:provider,manual_cash,manual_bank'],
        ];
    }
}
