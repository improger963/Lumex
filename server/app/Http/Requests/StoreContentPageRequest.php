<?php

namespace App\Http\Requests;

use App\Enums\ContentStatus;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Creates a static content page (V9 §1).
 *
 * A page's identity IS its slug -- the record key is derived as `page:{slug}` --
 * so slug format is validated here and the document body is validated by
 * ContentDocumentValidator against the page shape.
 */
final class StoreContentPageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('content.pages') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'slug' => ['required', 'string', 'max:160', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
            'title' => ['required', 'array'],
            'title.hy' => ['nullable', 'string', 'max:255'],
            'title.ru' => ['nullable', 'string', 'max:255'],
            'body' => ['sometimes', 'array'],
            'status' => ['sometimes', 'string', 'in:'.implode(',', array_column(ContentStatus::cases(), 'value'))],
            'seoTitleHy' => ['nullable', 'string', 'max:180'],
            'seoTitleRu' => ['nullable', 'string', 'max:180'],
            'seoDescriptionHy' => ['nullable', 'string', 'max:320'],
            'seoDescriptionRu' => ['nullable', 'string', 'max:320'],
        ];
    }

    /**
     * Builds the PageContent document the editor would have authored, so a created
     * page is indistinguishable from a seeded one.
     *
     * @return array<string, mixed>
     */
    public function document(): array
    {
        $v = $this->validated();

        $document = [
            'slug' => (string) $v['slug'],
            'title' => [
                'hy' => (string) ($v['title']['hy'] ?? ''),
                'ru' => (string) ($v['title']['ru'] ?? ''),
            ],
            'body' => [
                'hy' => $v['body']['hy'] ?? [],
                'ru' => $v['body']['ru'] ?? [],
            ],
        ];

        $seo = [];

        foreach (['titleHy', 'titleRu', 'descriptionHy', 'descriptionRu'] as $suffix) {
            $value = $v['seo'.ucfirst($suffix)] ?? null;

            if (is_string($value) && trim($value) !== '') {
                $field = str_starts_with($suffix, 'title') ? 'title' : 'description';
                $locale = str_ends_with($suffix, 'Hy') ? 'hy' : 'ru';
                $seo[$field][$locale] = trim($value);
            }
        }

        if ($seo !== []) {
            $document['seo'] = $seo;
        }

        return $document;
    }

    public function desiredStatus(): ContentStatus
    {
        return ContentStatus::tryFrom((string) ($this->input('status') ?? '')) ?? ContentStatus::Draft;
    }
}
