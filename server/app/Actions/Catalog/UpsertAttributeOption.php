<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\AttributeOption;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create / update an option of a select/multi_select attribute (V3 §09).
 *
 * `value` is the machine value (unique per attribute, enforced by the
 * attribute_options_unique index); the human label is localized AR/RU. Rejects
 * option maintenance on a non-option attribute type so specs stay coherent.
 */
final class UpsertAttributeOption
{
    use RecordsCatalogMutation;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, AttributeDefinition $attribute, ?AttributeOption $option, array $input): AttributeOption
    {
        if (! $attribute->type->usesOptions()) {
            throw new ApiException(422, 'INVALID_ATTRIBUTE_VALUE', __('catalog.errors.UNKNOWN_ATTRIBUTE', ['code' => $attribute->code]));
        }

        $isCreate = $option === null;
        $value = (string) ($input['value'] ?? $option?->value ?? '');

        $result = DB::transaction(function () use ($actor, $attribute, $option, $input, $isCreate, $value): AttributeOption {
            if ($isCreate && AttributeOption::query()
                ->where('attribute_definition_id', $attribute->id)
                ->where('value', $value)->exists()) {
                throw new ApiException(409, 'CONFLICT', __('catalog.errors.DUPLICATE_RELATION'));
            }

            $attrs = [
                'attribute_definition_id' => $attribute->id,
                'value' => $value,
                'sort_order' => (int) ($input['order'] ?? $option?->sort_order ?? 0),
            ];
            if (array_key_exists('colorHex', $input)) {
                $attrs['color_hex'] = $input['colorHex'] !== null && $input['colorHex'] !== ''
                    ? ltrim((string) $input['colorHex'], '#')
                    : null;
            }

            if ($isCreate) {
                $option = AttributeOption::query()->create($attrs);
            } else {
                $option->forceFill($attrs)->save();
            }

            $map = [];
            foreach ((array) ($input['label'] ?? []) as $locale => $label) {
                $map[$locale]['label'] = $label;
            }
            if ($map !== []) {
                $option->setTranslations($map);
            }

            $this->emit(
                $this->request,
                AuditEvent::AttributeUpdated,
                'attribute.changed',
                'attribute_option',
                (string) $option->id,
                [(string) $option->id],
                $actor,
                hint: ['attributeId' => (string) $attribute->id, 'value' => $option->value],
                auditMeta: ['code' => $attribute->code, 'value' => $option->value],
                adminOnly: true,
            );

            return $option->refresh();
        });

        $this->cache->forgetFamily('attribute');
        $this->cache->forgetFamily('filters');

        return $result;
    }
}
