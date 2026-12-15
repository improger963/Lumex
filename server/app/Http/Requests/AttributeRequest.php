<?php

namespace App\Http\Requests;

use App\Enums\AttributeType;
use App\Http\Requests\Concerns\HasLocalizedRules;
use Illuminate\Foundation\Http\FormRequest;

/** Create/update an attribute definition (V3 §09). */
final class AttributeRequest extends FormRequest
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
        $isCreate = $this->route('attribute') === null;

        return array_merge(
            $this->localizedRules('label', $isCreate),
            [
                'code' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:90', 'regex:/^[a-z0-9_]+$/'],
                'type' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:'.implode(',', AttributeType::values())],
                'unit' => ['nullable', 'string', 'max:24'],
                'isFilterable' => ['sometimes', 'boolean'],
                'isComparable' => ['sometimes', 'boolean'],
                'order' => ['nullable', 'integer', 'min:0', 'max:100000'],
            ],
        );
    }
}
