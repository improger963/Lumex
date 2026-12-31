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
     * Apply the provided attribute values to a product (patch semantics: keys
     * absent from the input keep their stored rows, an explicit empty/null
     * value deletes the row; variant-scoped rows are untouched here).
     *
     * BUG-015: the previous loop iterated every definition and deleted any row
     * whose key was omitted, so a sparse edit or a category change silently
     * erased saved specifications. Only keys actually sent are touched now.
     *
     * @param  array<string, mixed>  $input  code => raw value
     * @param  array<string, AttributeDefinition>  $definitions  code => definition
     */
    public function replaceForProduct(int $productId, array $input, array $definitions): void
    {
        foreach ($input as $code => $raw) {
            $def = $definitions[$code] ?? null;
            if ($def === null) {
                // Unknown codes are rejected by the product Action against the
                // admin-managed definitions; importers pass only bound codes.
                continue;
            }
            $existing = ProductAttributeValue::query()
                ->where('product_id', $productId)
                ->where('attribute_definition_id', $def->id)
                ->whereNull('variant_id')
                ->first();

            if (! self::isFilled($raw)) {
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

    /**
     * Apply the provided attribute values to ONE variant of a product (§09, unified
     * creation §3). A variant may refine the family's specifications — a different
     * size, load rating or finish — without rewriting the product-level rows, so the
     * values are stored with `variant_id` set, which is exactly the shape the
     * storefront already merges over the parent defaults.
     *
     * Same patch semantics and the same validation as {@see replaceForProduct()}
     * because both go through {@see route()}; an unknown code is a refusal, never a
     * silently invented specification.
     *
     * @param  array<string, mixed>  $input  code => raw value
     */
    public function replaceForVariant(int $productId, int $variantId, array $input): void
    {
        foreach ($input as $code => $raw) {
            $def = AttributeDefinition::query()->where('code', (string) $code)->first();
            if ($def === null) {
                throw new ApiException(422, 'UNKNOWN_ATTRIBUTE', __('catalog.errors.UNKNOWN_ATTRIBUTE'), ['attributeCode' => (string) $code]);
            }
            $existing = ProductAttributeValue::query()
                ->where('product_id', $productId)
                ->where('attribute_definition_id', $def->id)
                ->where('variant_id', $variantId)
                ->first();

            if (! self::isFilled($raw)) {
                $existing?->delete();

                continue;
            }

            $row = $existing ?? new ProductAttributeValue([
                'product_id' => $productId,
                'attribute_definition_id' => $def->id,
                'variant_id' => $variantId,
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

        $structured = in_array($def->type, [AttributeType::MultiSelect, AttributeType::Measurement], true);
        if ((! $structured && ! is_scalar($raw))
            || ($def->type === AttributeType::MultiSelect && (! is_array($raw) || count(array_filter($raw, 'is_scalar')) !== count($raw)))
            || ($def->type === AttributeType::Measurement && (! is_scalar($raw) && ! is_array($raw)
                || is_array($raw) && count(array_filter($raw, fn ($value) => $value === null || is_scalar($value))) !== count($raw)))) {
            throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => $def->code]), ['attributeCode' => $def->code]);
        }

        switch ($def->type) {
            case AttributeType::Integer:
                if (! is_numeric($raw) || ! is_finite((float) $raw) || (int) $raw != (float) $raw) {
                    throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.attribute.integer', ['code' => $def->code]), ['attributeCode' => $def->code]);
                }
                $row->value_number = (int) $raw;
                break;
            case AttributeType::Decimal:
                if (! is_numeric($raw) || ! is_finite((float) $raw)) {
                    throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.attribute.decimal', ['code' => $def->code]), ['attributeCode' => $def->code]);
                }
                $row->value_number = (float) $raw;
                break;
            case AttributeType::Boolean:
                $row->value_bool = filter_var($raw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
                if ($row->value_bool === null) {
                    throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => $def->code]), ['attributeCode' => $def->code]);
                }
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
                    if (isset($raw['value']) && $raw['value'] !== '' && (! is_numeric($raw['value']) || ! is_finite((float) $raw['value']))) {
                        throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.attribute.decimal', ['code' => $def->code]), ['attributeCode' => $def->code]);
                    }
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
            throw new ApiException(422, 'UNKNOWN_ATTRIBUTE_OPTION', __('catalog.attribute.option', ['code' => $def->code, 'value' => $value]), ['attributeCode' => $def->code]);
        }

        return (int) $option->id;
    }

    /**
     * Whether a raw product/attribute input is considered "filled" for the
     * purpose of the publish-completeness check (§07).
     */
    public static function isFilled(mixed $raw): bool
    {
        return ! ($raw === null || (is_string($raw) && trim($raw) === '') || $raw === []);
    }
}
