<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Validator;

/**
 * Kickoff for a TAB.am category ingestion (source ingestion).
 *
 * Capability-gated the same way as the file import. The category URL is refused
 * unless it is HTTPS on the exact allowlisted host with no credentials and the
 * standard port — the same ceiling the runtime fetch guard enforces, so an unsafe
 * target never even opens a job. A category id, when supplied, must exist; the
 * importer still requires explicit mapping before any write.
 */
final class StartTabAmImportRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'categoryUrl' => ['required', 'string', 'max:500'],
            'categoryId' => ['nullable', 'integer', 'exists:categories,id'],
            'brandMap' => ['nullable', 'array'],
            'brandMap.*' => ['nullable', 'string', 'max:120'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $v): void {
            $url = (string) $this->input('categoryUrl');
            $parts = parse_url($url);
            $hosts = array_map(static fn ($h) => Str::lower((string) $h), (array) config('lumex.catalog.tabam.hosts'));

            if (($parts['scheme'] ?? '') !== 'https') {
                $v->errors()->add('categoryUrl', __('catalog.errors.UNSAFE_URL'));

                return;
            }
            if (! in_array(Str::lower((string) ($parts['host'] ?? '')), $hosts, true)) {
                $v->errors()->add('categoryUrl', __('catalog.errors.UNSAFE_URL'));

                return;
            }
            if (isset($parts['user']) || isset($parts['pass'])) {
                $v->errors()->add('categoryUrl', __('catalog.errors.UNSAFE_URL'));

                return;
            }
            if (isset($parts['port']) && (int) $parts['port'] !== (int) config('lumex.catalog.tabam.port', 443)) {
                $v->errors()->add('categoryUrl', __('catalog.errors.UNSAFE_URL'));
            }
        });
    }
}
