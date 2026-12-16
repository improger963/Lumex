<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Price import kickoff (Backend V5 §31). Accepts a CSV or JSON upload plus a mode
 * and an optional column map. The uploaded file is stored on the private disk and
 * processed in bounded batches; the request itself never mutates a price. Gated on
 * the dedicated `priceListImport` capability (§32) — importing prices is a distinct,
 * higher-trust action than reading the catalog.
 */
final class ImportPricesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('priceListImport') ?? false;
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
            'mode' => ['required', 'string', 'in:create,update,upsert'],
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
