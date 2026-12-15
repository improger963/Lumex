<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Inventory (opening-balance) import kickoff (V4 §27).
 *
 * Accepts a CSV/JSON upload of SKU → quantity rows plus an optional default
 * warehouse and column map. Gated on the `inventory` capability (distinct from
 * the product-import `products` grant). Like the product import, the request
 * never mutates stock — it only persists the upload for the batched processor,
 * which posts openings through the movement engine.
 */
final class ImportInventoryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('inventory') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'file' => [
                'required', 'file',
                'mimes:csv,txt,json',
                'max:'.config('lumex.catalog.import_max_kb', 20480),
            ],
            'format' => ['nullable', 'string', 'in:csv,json'],
            'warehouseId' => ['nullable', 'integer', 'min:1'],
            'columnMap' => ['nullable', 'array'],
            'dryRun' => ['sometimes', 'boolean'],
        ];
    }

    /** Infer the format from the uploaded file when not supplied explicitly. */
    public function detectedFormat(): string
    {
        if ($this->filled('format')) {
            return (string) $this->input('format');
        }

        return mb_strtolower((string) $this->file('file')->getClientOriginalExtension()) === 'json' ? 'json' : 'csv';
    }
}
