<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsLocalized;
use App\Models\ChartOfAccount;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Chart-of-accounts node projection (Backend V8 §08 / §61). Admin-only — the chart
 * is the internal operational ledger structure, never a public surface. Balances
 * are intentionally absent here (§08): they are derived on demand from posted
 * journal lines, not stored on the account.
 *
 * @mixin ChartOfAccount
 */
final class ChartOfAccountResource extends JsonResource
{
    use FormatsLocalized;

    public function __construct(
        ChartOfAccount $resource,
        private readonly bool $detail = false,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var ChartOfAccount $a */
        $a = $this->resource;
        $locale = app()->getLocale() ?: 'hy';

        $row = [
            'id' => (string) $a->id,
            'uuid' => $a->uuid,
            'code' => $a->code,
            'name' => $this->nameFor($a, $locale),
            'accountClass' => $a->account_class?->value,
            'accountClassLabel' => $a->account_class?->label(),
            'accountType' => $a->account_type,
            'normalBalance' => $a->normal_balance?->value,
            'parentId' => $a->parent_id !== null ? (string) $a->parent_id : null,
            'isPostable' => (bool) $a->is_postable,
            'isActive' => (bool) $a->is_active,
            'isSystem' => (bool) $a->is_system,
            'version' => (int) $a->version,
        ];

        if ($this->detail) {
            $row['currency'] = $a->currency;
            $row['openingBalanceMinor'] = (int) ($a->opening_balance_minor ?? 0);
            $row['childrenCount'] = $a->relationLoaded('children')
                ? $a->children->count()
                : $a->children()->count();
        }

        return $row;
    }

    private function nameFor(ChartOfAccount $a, string $locale): ?string
    {
        $column = match ($locale) {
            'ru' => $a->name_ru,
            'en' => $a->name_en,
            default => $a->name_hy,
        };

        // Fall back through en → hy so a partially-localized chart still renders.
        return $this->localized($column, $locale)
            ?? $this->localized($a->name_en, 'en')
            ?? $this->localized($a->name_hy, 'hy');
    }
}
