<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Exceptions\ApiException;
use App\Models\PriceList;
use App\Models\User;
use Illuminate\Http\Request;

/**
 * Retire a price list (Backend V5 §07).
 *
 * Deactivation, never deletion: historical items stay so past quotes and
 * price history keep resolving to the list they were computed against. The
 * engine drops the list from selection at the next read — no scheduled
 * transition is involved (§17 applies to promotions only).
 */
final class RetirePriceList
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    public function handle(User $actor, PriceList $list, mixed $expectedVersion = null): PriceList
    {
        $this->guardVersion((int) $list->version, $expectedVersion);

        if (! $list->is_active) {
            throw new ApiException(422, 'ALREADY_RETIRED', __('pricing.errors.ALREADY_RETIRED'));
        }

        $list->forceFill(['is_active' => false, 'updated_by' => $actor->id])->save();
        $this->bumpVersion($list);
        $list->refresh();

        $this->emit(
            $this->request,
            AuditEvent::PriceListRetired,
            'price_list.retired',
            'price_list',
            (string) $list->id,
            [(string) $list->id],
            $actor,
            changedFields: ['is_active'],
            auditMeta: ['code' => $list->code],
            version: (int) $list->version,
        );

        return $list;
    }
}
