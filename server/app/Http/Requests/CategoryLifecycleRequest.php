<?php

namespace App\Http\Requests;

use App\Actions\Catalog\ManageCategoryLifecycle;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Explicit category lifecycle transition (BUG-002). Mirrors BrandLifecycleRequest:
 * guards the payload shape while ManageCategoryLifecycle + CategoryPolicy enforce
 * the per-action permission and hierarchy constraints.
 */
final class CategoryLifecycleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('categories') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'action' => ['required', Rule::in(ManageCategoryLifecycle::ACTIONS)],
            'expectedVersion' => ['nullable', 'integer', 'min:1'],
        ];
    }
}
