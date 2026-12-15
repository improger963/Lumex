<?php

namespace App\Enums;

/**
 * Dynamic attribute value types (§09).
 *
 * The type decides which column of product_attribute_values carries the value
 * and how the filter engine queries it: text/measurement literals go to
 * value_text, numbers to value_number, booleans to value_bool, selection to
 * value_option_id / value_multi. This keeps MySQL filtering efficient instead
 * of parsing a description blob.
 */
enum AttributeType: string
{
    case Text = 'text';
    case Integer = 'integer';
    case Decimal = 'decimal';
    case Boolean = 'boolean';
    case Select = 'select';
    case MultiSelect = 'multi_select';
    case Measurement = 'measurement';

    /** @return list<string> */
    public static function values(): array
    {
        return array_column(self::cases(), 'value');
    }

    /** Types that require an attribute_options list to back their values. */
    public function usesOptions(): bool
    {
        return $this === self::Select || $this === self::MultiSelect;
    }

    /** Which storage column the value is routed to (§09). */
    public function storageColumn(): string
    {
        return match ($this) {
            self::Integer, self::Decimal => 'value_number',
            self::Boolean => 'value_bool',
            self::Select => 'value_option_id',
            self::MultiSelect => 'value_multi',
            default => 'value_text',
        };
    }

    /** Numeric types support range filters (min/max) in §17. */
    public function isNumeric(): bool
    {
        return $this === self::Integer || $this === self::Decimal || $this === self::Measurement;
    }
}
