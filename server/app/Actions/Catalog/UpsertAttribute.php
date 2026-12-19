<?php

namespace App\Actions\Catalog;

use App\Actions\Catalog\Concerns\RecordsCatalogMutation;
use App\Actions\Catalog\Concerns\ResolvesReservedIdentifiers;
use App\Enums\AttributeType;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\AttributeDefinition;
use App\Models\User;
use App\Support\CatalogCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create / update an attribute definition (V3 §09).
 *
 * `code` is the stable machine key (unique); the label is localized AR/RU in
 * attribute_translations. Options for select/multi_select types are managed
 * separately by UpsertAttributeOption. Changing an option-bearing type to a
 * non-option type is refused while options exist, so no typed value is orphaned.
 */
final class UpsertAttribute
{
    use RecordsCatalogMutation;
    use ResolvesReservedIdentifiers;

    public function __construct(
        private readonly Request $request,
        private readonly CatalogCache $cache,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function handle(User $actor, ?AttributeDefinition $attribute, array $input): AttributeDefinition
    {
        $isCreate = $attribute === null;

        $result = DB::transaction(function () use ($actor, $attribute, $input, $isCreate): AttributeDefinition {
            $code = (string) ($input['code'] ?? $attribute?->code ?? '');
            $type = isset($input['type']) ? AttributeType::from($input['type']) : $attribute?->type;
            if ($type === null) {
                throw new ApiException(422, 'VALIDATION_ERROR', __('catalog.errors.UNKNOWN_ATTRIBUTE'));
            }

            // BUG-001 (same class): `code` is UNIQUE but the check only ran on create,
            // so renaming an attribute onto a taken code reached the DB index (500).
            $this->assertIdentifierFree(AttributeDefinition::class, 'code', $code, 'code', 'ATTRIBUTE_CODE_TAKEN', $attribute?->id);

            // Guard a destructive type change that would orphan stored values.
            if (! $isCreate && $attribute->type->usesOptions() && ! $type->usesOptions() && $attribute->options()->exists()) {
                throw new ApiException(409, 'CATEGORY_IN_USE', __('catalog.errors.INVALID_ATTRIBUTE_VALUE', ['code' => $code]));
            }

            $attrs = [
                'code' => $code,
                'type' => $type,
                'unit' => $input['unit'] ?? $attribute?->unit,
                'is_filterable' => (bool) ($input['isFilterable'] ?? $attribute?->is_filterable ?? false),
                'is_comparable' => (bool) ($input['isComparable'] ?? $attribute?->is_comparable ?? false),
                'sort_order' => (int) ($input['order'] ?? $attribute?->sort_order ?? 0),
            ];

            if ($isCreate) {
                $attribute = AttributeDefinition::query()->create($attrs);
            } else {
                $attribute->forceFill($attrs)->save();
            }

            $map = [];
            foreach ((array) ($input['label'] ?? []) as $locale => $value) {
                $map[$locale]['label'] = $value;
            }
            if ($map !== []) {
                $attribute->setTranslations($map);
            }

            $this->emit(
                $this->request,
                AuditEvent::AttributeUpdated,
                'attribute.changed',
                'attribute',
                (string) $attribute->id,
                [(string) $attribute->id],
                $actor,
                hint: ['code' => $attribute->code, 'type' => $attribute->type->value],
                changedFields: array_keys($attrs),
                auditMeta: ['code' => $attribute->code],
                adminOnly: true,
            );

            return $attribute->refresh();
        });

        $this->cache->forgetFamily('attribute');
        $this->cache->forgetFamily('filters');
        $this->cache->forgetFamily('product');

        return $result;
    }
}
