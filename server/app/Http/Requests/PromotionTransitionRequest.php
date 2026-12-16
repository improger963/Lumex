<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Explicit promotion lifecycle transition (Backend V5 §17 / §29).
 *
 * There is deliberately no generic "set status" endpoint — every change is a
 * named verb the TransitionPromotion machine validates (schedule/activate/pause/
 * archive), each with its own window + content prerequisites. The optimistic
 * lock token is optional but honoured when supplied (§33).
 */
final class PromotionTransitionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()?->canPermission('discounts') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'action' => ['required', 'string', 'in:schedule,activate,pause,archive'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    public function action(): string
    {
        return (string) $this->validated('action');
    }

    public function expectedVersion(): mixed
    {
        return $this->validated('expectedVersion');
    }
}
