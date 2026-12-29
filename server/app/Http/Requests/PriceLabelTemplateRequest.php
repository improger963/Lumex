<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

/**
 * Create/update a reusable price-label template (Visual Price Label Designer §12).
 *
 * The template is design metadata only — millimetre geometry, canvas layout and the
 * ordered element definitions. Geometry is validated numerically (millimetres, never
 * pixels) and every element is constrained to a known type. §12 forbids arbitrary
 * HTML/JS reaching a printed sticker, so a deep scan rejects markup/script/protocol
 * payloads anywhere inside the JSON before it is persisted; the frontend renderer
 * only ever builds typed DOM from these values (never dangerouslySetInnerHTML), so
 * this is a defence-in-depth boundary rather than the sole guard.
 *
 * `expectedVersion` follows the catalog optimistic-lock convention; a stale token is
 * refused with VERSION_CONFLICT inside the Action, not here.
 */
final class PriceLabelTemplateRequest extends FormRequest
{
    /** Element kinds the designer can emit. Anything else is rejected at the boundary. */
    public const ELEMENT_TYPES = [
        'text', 'image', 'dynamic', 'qr', 'barcode', 'line', 'rect', 'circle',
    ];

    public function authorize(): bool
    {
        // Writes are admin-only (§12). Reads go through the policy in the controller;
        // this request is only bound to the create/update/duplicate routes.
        return $this->user()?->canPermission('priceLabels.manage') ?? false;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('template') === null;

        return [
            'name' => [$isCreate ? 'required' : 'sometimes', 'string', 'min:1', 'max:160'],
            'width_mm' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:5', 'max:1000'],
            'height_mm' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:5', 'max:1000'],
            'orientation' => ['sometimes', 'string', 'in:portrait,landscape'],
            'layout' => [$isCreate ? 'required' : 'sometimes', 'array'],
            'elements' => [$isCreate ? 'required' : 'sometimes', 'array', 'max:300'],
            'elements.*.id' => ['required_with:elements', 'string', 'max:64'],
            'elements.*.type' => ['required_with:elements', 'string', 'max:32'],
            'elements.*.x' => ['sometimes', 'numeric', 'min:0', 'max:2000'],
            'elements.*.y' => ['sometimes', 'numeric', 'min:0', 'max:2000'],
            'elements.*.width' => ['sometimes', 'numeric', 'min:0', 'max:2000'],
            'elements.*.height' => ['sometimes', 'numeric', 'min:0', 'max:2000'],
            'elements.*.rotation' => ['sometimes', 'numeric', 'min:-360', 'max:360'],
            'elements.*.z' => ['sometimes', 'integer', 'min:0', 'max:100000'],
            'print_preferences' => ['sometimes', 'nullable', 'array'],
            'is_default' => ['sometimes', 'boolean'],
            'schema_version' => ['sometimes', 'integer', 'min:1', 'max:255'],
            'expectedVersion' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * Reject any element whose declared type is unknown and scan the whole JSON
     * payload for markup/script/protocol injection (§12). Runs after the base rules
     * so structural failures surface first.
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                $elements = (array) $this->input('elements', []);
                foreach ($elements as $i => $element) {
                    $type = is_array($element) ? ($element['type'] ?? null) : null;
                    if (! is_string($type) || ! in_array($type, self::ELEMENT_TYPES, true)) {
                        $validator->errors()->add("elements.$i.type", 'Unsupported element type.');
                    }
                }

                foreach (['layout', 'elements', 'print_preferences'] as $bag) {
                    $value = $this->input($bag);
                    if (is_array($value) && $this->containsUnsafePayload($value)) {
                        $validator->errors()->add($bag, 'Template content must not contain HTML, scripts or unsafe URLs.');
                    }
                }
            },
        ];
    }

    /**
     * Deep-scan a decoded JSON tree for values that could be interpreted as markup,
     * an active content protocol or an event-handler attribute if they ever reached
     * the DOM. Text is normally React-escaped, so this is a conservative boundary.
     *
     * @param  array<mixed>  $node
     */
    private function containsUnsafePayload(array $node): bool
    {
        foreach ($node as $value) {
            if (is_array($value)) {
                if ($this->containsUnsafePayload($value)) {
                    return true;
                }

                continue;
            }

            if (! is_string($value)) {
                continue;
            }

            $lower = mb_strtolower(trim($value));

            if (str_contains($lower, '<') || str_contains($lower, '>')) {
                return true;
            }
            if (preg_match('/^\s*(javascript|data|vbscript):/i', $lower) === 1) {
                return true;
            }
        }

        return false;
    }
}
