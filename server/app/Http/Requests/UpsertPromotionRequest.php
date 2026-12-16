<?php

namespace App\Http\Requests;

use App\Enums\CustomerPricingGroup;
use App\Enums\PromotionBenefitType;
use App\Enums\PromotionConditionType;
use App\Enums\PromotionStatus;
use App\Enums\PromotionTargetType;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Create/update a promotion campaign (Backend V5 §12–§17 / §29).
 *
 * The rule set (targets, conditions, benefits) is validated for SHAPE here and
 * for CROSS-FIELD authority in UpsertPromotion — one place decides money rules,
 * never two. Localized copy ({hy,ru} per field) is reshaped into the translations
 * map the Action persists. Status here excludes Archived (that is a lifecycle
 * transition), matching UpsertPromotion's refusal to archive via field edit.
 */
final class UpsertPromotionRequest extends FormRequest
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
        $isCreate = $this->route('promotion') === null;

        $statuses = array_values(array_filter(
            PromotionStatus::values(),
            static fn (string $s): bool => ! in_array($s, ['archived', 'expired'], true),
        ));

        return [
            'status' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:'.implode(',', $statuses)],
            'priority' => ['sometimes', 'integer', 'min:1', 'max:1000'],
            'exclusive' => ['sometimes', 'boolean'],
            'startsAt' => ['nullable', 'date'],
            'endsAt' => ['nullable', 'date', 'after:startsAt'],
            'usageLimit' => ['nullable', 'integer', 'min:1'],
            'perCustomerLimit' => ['nullable', 'integer', 'min:1'],
            'mediaRef' => ['nullable', 'string', 'max:255'],
            'internalNotes' => ['nullable', 'string', 'max:4000'],
            'title' => [$isCreate ? 'required' : 'sometimes', 'array'],
            'title.hy' => [$isCreate ? 'required' : 'nullable', 'string', 'max:180'],
            'title.ru' => ['nullable', 'string', 'max:180'],
            'description' => ['sometimes', 'array'],
            'description.hy' => ['nullable', 'string', 'max:2000'],
            'description.ru' => ['nullable', 'string', 'max:2000'],
            'targets' => ['sometimes', 'array'],
            'targets.*.type' => ['required_with:targets', 'string', 'in:'.implode(',', PromotionTargetType::values())],
            'targets.*.id' => ['nullable', 'integer', 'min:1'],
            'targets.*.value' => ['nullable', 'string', 'max:64'],
            'targets.*.exclude' => ['sometimes', 'boolean'],
            'conditions' => ['sometimes', 'array'],
            'conditions.*.type' => ['required_with:conditions', 'string', 'in:'.implode(',', PromotionConditionType::values())],
            'conditions.*.qty' => ['nullable', 'numeric', 'gt:0'],
            'conditions.*.minSubtotal' => ['nullable', 'numeric', 'gt:0'],
            'conditions.*.code' => ['nullable', 'string', 'max:64'],
            'conditions.*.group' => ['nullable', 'string', 'in:'.implode(',', CustomerPricingGroup::values())],
            'benefits' => [$isCreate ? 'required' : 'sometimes', 'array', 'min:1'],
            'benefits.*.type' => ['required_with:benefits', 'string', 'in:'.implode(',', PromotionBenefitType::values())],
            'benefits.*.percent' => ['nullable', 'integer', 'min:1', 'max:100'],
            'benefits.*.amount' => ['nullable', 'numeric', 'gt:0'],
            'benefits.*.salePrice' => ['nullable', 'numeric', 'gt:0'],
            'benefits.*.cap' => ['nullable', 'numeric', 'gt:0'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $out = [];

        foreach (['status' => 'status', 'priority' => 'priority', 'startsAt' => 'starts_at', 'endsAt' => 'ends_at', 'usageLimit' => 'usage_limit', 'perCustomerLimit' => 'per_customer_limit', 'mediaRef' => 'media_ref', 'internalNotes' => 'internal_notes', 'expectedVersion' => 'expected_version'] as $wire => $domain) {
            if (array_key_exists($wire, $v)) {
                $out[$domain] = $v[$wire];
            }
        }

        if (array_key_exists('exclusive', $v)) {
            $out['is_exclusive'] = (bool) $v['exclusive'];
        }

        if (isset($v['targets'])) {
            $out['targets'] = array_map(
                static fn (array $t): array => array_filter([
                    'type' => $t['type'],
                    'id' => $t['id'] ?? null,
                    'value' => $t['value'] ?? null,
                    'exclude' => $t['exclude'] ?? false,
                ], static fn ($x): bool => $x !== null),
                $v['targets'],
            );
        }

        if (isset($v['conditions'])) {
            $out['conditions'] = array_map(
                static fn (array $c): array => array_filter([
                    'type' => $c['type'],
                    'qty' => isset($c['qty']) ? (string) $c['qty'] : null,
                    'min_subtotal' => $c['minSubtotal'] ?? null,
                    'code' => $c['code'] ?? null,
                    'group' => $c['group'] ?? null,
                ], static fn ($x): bool => $x !== null),
                $v['conditions'],
            );
        }

        if (isset($v['benefits'])) {
            $out['benefits'] = array_map(
                static fn (array $b): array => array_filter([
                    'type' => $b['type'],
                    'percent' => $b['percent'] ?? null,
                    'amount' => $b['amount'] ?? null,
                    'sale_price' => $b['salePrice'] ?? null,
                    'cap' => $b['cap'] ?? null,
                ], static fn ($x): bool => $x !== null),
                $v['benefits'],
            );
        }

        $translations = $this->translationsFrom($v);

        if ($translations !== []) {
            $out['translations'] = $translations;
        }

        return $out;
    }

    /**
     * Reshape {title:{hy,ru}, description:{hy,ru}} into {locale:{title,description}}.
     *
     * @param  array<string, mixed>  $v
     * @return array<string, array<string, string>>
     */
    private function translationsFrom(array $v): array
    {
        $out = [];

        foreach (['title', 'description'] as $field) {
            foreach ((array) ($v[$field] ?? []) as $locale => $text) {
                if (is_string($text) && trim($text) !== '') {
                    $out[$locale][$field] = $text;
                }
            }
        }

        return $out;
    }
}
