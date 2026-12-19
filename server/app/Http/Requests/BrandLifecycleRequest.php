<?php

namespace App\Http\Requests;

use App\Actions\Catalog\ManageBrandLifecycle;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Explicit brand lifecycle transition (BUG-002). The allowed verbs are the ones
 * ManageBrandLifecycle understands; the policy + action still enforce per-action
 * permissions and state constraints, so this request only guards the payload shape.
 */
final class BrandLifecycleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('brands') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'action' => ['required', Rule::in(ManageBrandLifecycle::ACTIONS)],
            'expectedVersion' => ['nullable', 'integer', 'min:1'],
        ];
    }
}
