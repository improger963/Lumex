<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Product image upload (V3 §12). Enforces authorized upload, file-size limit,
 * MIME whitelist AND real image content (`image` rule inspects the file signature,
 * rejecting executable/unsafe payloads). Alternatively accepts an already-stored
 * reference path for reordering / linking.
 */
final class ProductImageRequest extends FormRequest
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
            'file' => ['required_without:path', 'nullable', 'image', 'mimes:jpg,jpeg,png,webp,avif', 'max:'.config('lumex.catalog.image_max_kb', 8192)],
            'path' => ['required_without:file', 'nullable', 'string', 'max:2048'],
            'type' => ['sometimes', 'string', 'in:primary,gallery,technical,detail'],
            'variantId' => ['nullable', 'integer', 'exists:product_variants,id'],
            'alt.hy' => ['nullable', 'string', 'max:255'],
            'alt.ru' => ['nullable', 'string', 'max:255'],
            'order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'sourceUrl' => ['nullable', 'url:http,https', 'max:2048'],
        ];
    }
}
