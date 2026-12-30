<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Cooperative control verbs for a TAB.am staging run. The service performs every
 * transition as a compare-and-set, so an invalid or racing verb is reported with
 * the authoritative current status instead of corrupting the walk.
 */
final class TabAmRunControlRequest extends FormRequest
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
            'action' => ['required', 'string', 'in:pause,resume,cancel,retry,next'],
        ];
    }
}
