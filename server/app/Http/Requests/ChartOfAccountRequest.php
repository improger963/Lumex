<?php

namespace App\Http\Requests;

use App\Enums\AccountClass;
use App\Enums\PostingDirection;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Create/update a chart-of-accounts node (Backend V8 §08 / §61). Localized names
 * arrive as flat camelCase fields and are assembled into the JSON columns by the
 * controller. `system` accounts may be relabeled/remapped but their code and
 * posting-eligibility are constrained server-side, not here.
 */
final class ChartOfAccountRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('finance') ?? false;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $isCreate = $this->route('account') === null;
        $id = $isCreate ? null : $this->route('account')->id;

        return [
            'code' => [
                $isCreate ? 'required' : 'sometimes',
                'string', 'max:40', 'regex:/^[A-Za-z0-9.\-]+$/',
                Rule::unique('chart_of_accounts', 'code')->ignore($id),
            ],
            'nameEn' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:160'],
            'nameHy' => ['sometimes', 'nullable', 'string', 'max:160'],
            'nameRu' => ['sometimes', 'nullable', 'string', 'max:160'],
            'accountClass' => [$isCreate ? 'required' : 'sometimes', Rule::enum(AccountClass::class)],
            'accountType' => ['sometimes', 'nullable', 'string', 'max:32'],
            'normalBalance' => ['sometimes', 'nullable', Rule::enum(PostingDirection::class)],
            'parentId' => ['sometimes', 'nullable', 'integer', Rule::exists('chart_of_accounts', 'id')],
            'currency' => ['sometimes', 'nullable', 'string', 'size:3'],
            'isPostable' => ['sometimes', 'boolean'],
            'isActive' => ['sometimes', 'boolean'],
            'openingBalanceMinor' => ['sometimes', 'integer', 'min:0'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }
}
