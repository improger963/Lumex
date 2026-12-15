<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Record counted quantities for an open count (V4 §13). Keyed by the same
 * sellable identity that seeded the count lines; differences are recomputed
 * server-side against the expected snapshot. Only draft/in-progress counts
 * accept lines (guard lives in RecordCountLines).
 */
final class RecordCountLinesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'lines' => ['required', 'array', 'min:1', 'max:500'],
            'lines.*.sellableType' => ['required', 'string', 'in:product,variant'],
            'lines.*.sellableId' => ['required', 'integer', 'min:1'],
            'lines.*.countedQty' => ['required', 'numeric', 'min:0'],
            'lines.*.note' => ['nullable', 'string', 'max:500'],
        ];
    }
}
