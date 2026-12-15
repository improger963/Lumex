<?php

namespace App\Support;

use App\Enums\AttributeType;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\AttributeOption;
use App\Models\ProductAttributeValue;

/**
 * Coerces raw attribute input (from a product request or an import row) into the
 * typed columns of product_attribute_values, validating against the attribute
 * definition (§09). This is the single write path for spec values so both the
 * product Actions and the importer enforce identical, category-specific rules
 * and never invent specifications.
 *
 * Raw input shape per attribute code:
 *   text/measurement  -> string
 *   integer/decimal   -> numeric scalar
 *   boolean           -> bool
 *   select            -> option value (string)
 *   multi_select      -> list of option values
 */
final class AttributeValueResolver
{
    /**
     * Persist the full attribute value set for a product (full replace of the
     * base-product rows; variant-scoped rows are untouched here).
     *
     * @param  array<string, mixed>  $input  code => raw value
     * @param  array<string, AttributeDefinition>  $definitions  code => definition
     */
    public function replaceForProduct(int $productId, array $input, array $definitions): void
    {
        foreach ($definitions as $code => $def) {
            $present = array_key_exists($code, $input);
            $raw = $input[$code] ?? null;
            $existing = ProductAttributeValue::query()
                ->where('product_id', $productId)
                ->where('attribute_definition_id', $def->id)
                ->whereNull('variant_id')
                ->first();

            if (! $present || $raw === null || $raw === '' || $raw === []) {
                $existing?->delete();

                continue;
            }

            $row = $existing ?? new ProductAttributeValue([
                'product_id' => $productId,
                'attribute_definition_id' => $def->id,
                'variant_id' => null,
            ]);
            $row->value_type = $def->type;
            $this->route($row, $def, $raw);
            $row->save();
        }
    }

    private function route(ProductAttributeValue $row, AttributeDefinition $def, mixed $raw): void
    {
        // Clear all typed columns first so a type change never leaves stale data.
        $row->value_text = null;
        $row->value_number = null;
        $row->value_bool = null;
        $row->value_option_id = null;
        $row->value_multi = null;
        $row->value_unit = null;

        switch ($def->type) {
            case AttributeType::Integer:
                if (! is_numeric($raw) || (int) $raw != (float) $raw) {
                    throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.attribute.integer', ['code' => $def->code]));
                }
                $row->value_number = (int) $raw;
                break;
            case AttributeType::Decimal:
                if (! is_numeric($raw)) {
                    throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.attribute.decimal', ['code' => $def->code]));
                }
                $row->value_number = (float) $raw;
                break;
            case AttributeType::Boolean:
                $row->value_bool = filter_var($raw, FILTER_VALIDATE_BOOLEAN);
                break;
            case AttributeType::Select:
                $option = $this->resolveOption($def, (string) $raw);
                $row->value_option_id = $option;
                break;
            case AttributeType::MultiSelect:
                $ids = [];
                foreach ((array) $raw as $v) {
                    $id = $this->resolveOption($def, (string) $v);
                    if ($id !== null) {
                        $ids[] = $id;
                    }
                }
                $row->value_multi = $ids;
                break;
            case AttributeType::Measurement:
                if (is_array($raw)) {
                    $row->value_number = isset($raw['value']) && is_numeric($raw['value']) ? (float) $raw['value'] : null;
                    $row->value_unit = isset($raw['unit']) ? (string) $raw['unit'] : $def->unit;
                    $row->value_text = $row->value_number === null ? (string) ($raw['text'] ?? '') : null;
                } else {
                    $row->value_text = (string) $raw;
                    $row->value_unit = $def->unit;
                }
                break;
            case AttributeType::Text:
            default:
                $row->value_text = (string) $raw;
        }
    }

    /** @return int|null the option id, or null when the value has no matching option */
    private function resolveOption(AttributeDefinition $def, string $value): ?int
    {
        $option = AttributeOption::query()
            ->where('attribute_definition_id', $def->id)
            ->where('value', $value)
            ->first();

        if ($option === null) {
            throw new ApiException(422, 'UNKNOWN_ATTRIBUTE_OPTION', __('catalog.attribute.option', ['code' => $def->code, 'value' => $value]));
        }

        return (int) $option->id;
    }

    /**
     * Whether a raw product/attribute input is considered "filled" for the
     * purpose of the publish-completeness check (§07).
     */
    public static function isFilled(mixed $raw): bool
    {
        return ! ($raw === null || $raw === '' || $raw === []);
    }
}
