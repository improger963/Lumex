<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PriceListType;
use App\Exceptions\ApiException;
use App\Models\PriceList;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Create or update a price list (Backend V5 §07).
 *
 * Codes are unique (kept reserved after soft delete, same anti-reissue rule
 * as coupons) and selection stays deterministic: priority ascending, then id
 * — this action is where priority is chosen, the engine only reads it.
 * Retail lists mirror base prices; WHOLESALE/VIP/CUSTOMER lists are
 * restricted and reach only eligible buyers (§08) — visibility is enforced
 * at read time through PriceListResolver, never by hiding rows here.
 */
final class UpsertPriceList
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{list: PriceList, created: bool}
     */
    public function handle(User $actor, array $input, ?PriceList $list = null): array
    {
        $created = $list === null;

        // An update is a PARTIAL edit: the code is optional in the request
        // contract, so a payload that only flips `active` must not be refused
        // for a missing code — the stored code stays authoritative until it is
        // explicitly changed.
        $code = array_key_exists('code', $input)
            ? strtoupper(trim((string) $input['code']))
            : (string) ($list?->code ?? '');

        if ($code === '' || ! preg_match('/^[A-Z0-9][A-Z0-9_-]{1,31}$/', $code)) {
            throw new ApiException(422, 'CODE_INVALID', __('pricing.errors.CODE_INVALID'));
        }

        if (! isset($input['type']) && $list === null) {
            throw new ApiException(422, 'TYPE_REQUIRED', __('pricing.errors.TYPE_REQUIRED'));
        }

        $type = isset($input['type'])
            ? (PriceListType::tryFrom((string) $input['type']) ?? throw new ApiException(422, 'TYPE_INVALID', __('pricing.errors.TYPE_INVALID')))
            : $list->type;

        $priority = (int) ($input['priority'] ?? $list?->priority ?? 100);
        $priority = max(1, min($priority, 1_000_000));

        $validFrom = $input['valid_from'] ?? $list?->valid_from ?? null;
        $validTo = $input['valid_to'] ?? $list?->valid_to ?? null;
        if ($validFrom !== null && $validTo !== null && $validFrom >= $validTo) {
            throw new ApiException(422, 'WINDOW_INVALID', __('pricing.errors.WINDOW_INVALID'));
        }

        if ($list === null) {
            $list = new PriceList(['code' => $code]);
            $list->created_by = $actor->id;
        } else {
            $this->guardVersion((int) $list->version, $input['expected_version'] ?? null);

            $clash = PriceList::withTrashed()->where('code', $code)->whereKeyNot($list->id)->exists();
            if ($clash) {
                throw new ApiException(409, 'CODE_TAKEN', __('pricing.errors.CODE_TAKEN'));
            }
        }

        if ($created && PriceList::withTrashed()->where('code', $code)->exists()) {
            throw new ApiException(409, 'CODE_TAKEN', __('pricing.errors.CODE_TAKEN'));
        }

        $list->fill([
            'code' => $code,
            'name' => $input['name'] ?? $list->name,
            'type' => $type->value,
            'currency' => config('lumex.pricing.currency', 'AMD'),
            'priority' => $priority,
            'is_active' => (bool) ($input['is_active'] ?? $list->is_active ?? true),
            'valid_from' => $validFrom,
            'valid_to' => $validTo,
            'notes' => $input['notes'] ?? $list->notes,
        ]);

        DB::transaction(function () use ($list, $actor, $created): void {
            $list->updated_by = $actor->id;
            $list->save();

            if (! $created) {
                $this->bumpVersion($list);
            }
        });

        $list->refresh();

        $this->emit(
            $this->request,
            $created ? AuditEvent::PriceListCreated : AuditEvent::PriceListUpdated,
            $created ? 'price_list.created' : 'price_list.updated',
            'price_list',
            (string) $list->id,
            [(string) $list->id],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version'])->all()),
            auditMeta: ['code' => $list->code, 'type' => $list->type->value],
            version: (int) $list->version,
        );

        // Cache invalidation lands with v5-cache (§27/§34).

        return ['list' => $list, 'created' => $created];
    }
}
