<?php

namespace App\Models;

use App\Enums\AttributeType;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One typed technical-attribute value for a product (optionally a variant)
 * (V3 §09).
 *
 * The matching column (value_text / value_number / value_bool / value_option_id
 * / value_multi) is chosen by AttributeType::storageColumn(); only one is set
 * per row. This is what makes MySQL filtering efficient (§17) instead of
 * parsing a free-text spec blob.
 */
class ProductAttributeValue extends Model
{
    protected $table = 'product_attribute_values';

    protected $fillable = [
        'product_id', 'attribute_definition_id', 'variant_id', 'value_type',
        'value_text', 'value_number', 'value_bool', 'value_option_id', 'value_multi', 'value_unit',
    ];

    protected function casts(): array
    {
        return [
            'value_type' => AttributeType::class,
            'value_number' => 'decimal:4',
            'value_bool' => 'boolean',
            'value_multi' => 'array',
        ];
    }

    /** @return BelongsTo<Product> */
    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    /** @return BelongsTo<AttributeDefinition> */
    public function attribute(): BelongsTo
    {
        return $this->belongsTo(AttributeDefinition::class, 'attribute_definition_id');
    }

    /** @return BelongsTo<AttributeOption> */
    public function option(): BelongsTo
    {
        return $this->belongsTo(AttributeOption::class, 'value_option_id');
    }

    /**
     * The stored row decoded back into the client's raw input shape for its type
     * (§09). This is the single decode paired with AttributeValueResolver's encode,
     * so an editor prefills exactly what a write would send instead of each
     * projection re-inventing its own representation.
     */
    public function rawValue(): mixed
    {
        return match ($this->value_type) {
            AttributeType::Boolean => $this->value_bool,
            AttributeType::Select => $this->relationLoaded('option') ? $this->option?->value : null,
            AttributeType::MultiSelect => $this->relationLoaded('attribute')
                && $this->attribute?->relationLoaded('options')
                ? $this->attribute->options->whereIn('id', $this->value_multi ?? [])->pluck('value')->all()
                : [],
            AttributeType::Integer => $this->value_number !== null ? (int) $this->value_number : null,
            AttributeType::Decimal => $this->value_number !== null ? (float) $this->value_number : null,
            AttributeType::Measurement => [
                'value' => $this->value_number !== null ? (float) $this->value_number : null,
                'text' => $this->value_text,
                'unit' => $this->value_unit,
            ],
            default => $this->value_text ?? $this->value_number,
        };
    }
}
