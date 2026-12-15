<?php

namespace App\Http\Requests;

use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;

/** Create/update an attribute option (select / multi_select backing values, §09). */
final class AttributeOptionRequest extends FormRequest
{
    use HasLocalizedRules;

    public function authorize(): bool
    {
        return $this->user()?->canPermission('products') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('option') === null;

        return array_merge(
            $this->localizedRules('label', $isCreate),
            [
                'value' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:120'],
                'colorHex' => ['nullable', 'string', 'regex:/^#?[0-9a-fA-F]{6}$/'],
                'order' => ['nullable', 'integer', 'min:0', 'max:100000'],
            ],
        );
    }
}
