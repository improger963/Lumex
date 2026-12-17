<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsLocalized;
use App\Models\FinancialAccount;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Settlement-account projection (Backend V8 §22 / §61). Cash / bank / provider-
 * clearing accounts used by the payment and finance surfaces. Confidential fields
 * (bank_reference, account_holder) are structurally omitted from non-privileged
 * projections (§25) — here they appear only for a `finance`-capable viewer.
 *
 * @mixin FinancialAccount
 */
final class FinancialAccountResource extends JsonResource
{
    use FormatsLocalized;

    public function __construct(
        FinancialAccount $resource,
        private readonly ?User $viewer = null,
    ) {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var FinancialAccount $a */
        $a = $this->resource;
        $locale = app()->getLocale() ?: 'hy';
        $privileged = $this->viewer?->canPermission('finance') ?? true;

        $row = [
            'id' => (string) $a->id,
            'uuid' => $a->uuid,
            'code' => $a->code,
            'name' => $this->nameFor($a, $locale),
            'kind' => $a->kind,
            'currency' => $a->currency,
            'ledgerAccountId' => $a->ledger_account_id !== null ? (string) $a->ledger_account_id : null,
            'provider' => $a->provider,
            'warehouseId' => $a->warehouse_id !== null ? (string) $a->warehouse_id : null,
            'isActive' => (bool) $a->is_active,
            'version' => (int) $a->version,
        ];

        // §25 — bank material never rides a projection the operator is not
        // entitled to; privileged viewers get the reference + holder.
        if ($privileged) {
            $row['bankReference'] = $a->bank_reference;
            $row['accountHolder'] = $a->account_holder;
        }

        return $row;
    }

    private function nameFor(FinancialAccount $a, string $locale): ?string
    {
        $column = match ($locale) {
            'ru' => $a->name_ru,
            'en' => $a->name_en,
            default => $a->name_hy,
        };

        return $this->localized($column, $locale)
            ?? $this->localized($a->name_en, 'en')
            ?? $this->localized($a->name_hy, 'hy');
    }
}
