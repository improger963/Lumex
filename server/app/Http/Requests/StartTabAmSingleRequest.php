<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Validator;

/**
 * Kickoff for a TAB.am single-product preview (source ingestion).
 *
 * Same ceiling as the category mode: HTTPS, exact allowlisted host, no credentials,
 * standard port — enforced here and again by the runtime fetch guard. The category
 * id is a validated hint; approval still requires an explicit mapping.
 */
final class StartTabAmSingleRequest extends FormRequest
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
            'productUrl' => ['required', 'string', 'max:500'],
            'categoryId' => ['nullable', 'integer', 'exists:categories,id'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $v): void {
            $url = (string) $this->input('productUrl');
            $parts = parse_url($url);
            $hosts = array_map(static fn ($h) => Str::lower((string) $h), (array) config('lumex.catalog.tabam.hosts'));

            if (($parts['scheme'] ?? '') !== 'https'
                || ! in_array(Str::lower((string) ($parts['host'] ?? '')), $hosts, true)
                || isset($parts['user']) || isset($parts['pass'])
                || (isset($parts['port']) && (int) $parts['port'] !== (int) config('lumex.catalog.tabam.port', 443))) {
                $v->errors()->add('productUrl', __('catalog.errors.UNSAFE_URL'));
            }
        });
    }
}
