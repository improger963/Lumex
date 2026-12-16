<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\TaxMode;
use App\Exceptions\ApiException;
use App\Models\TaxConfiguration;
use App\Models\User;
use App\Support\Qty;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Configure taxation (Backend V5 §21) — the only source of tax truth.
 *
 * Rates arrive as exact decimal strings (floats refused), modes are the
 * established vocabulary (VAT in/out, turnover, none), and rows are
 * effective-dated so past quotes stay explainable. Exactly one ACTIVE default
 * is enforced here under a row lock: TaxResolver orders by default-first, so
 * two defaults would silently make resolution ambiguous. Nothing in this
 * action invents a rate — §21 forbids hardcoding unverified Armenian taxes;
 * the platform's authorized 20 % default is seeded as a regular row, and an
 * unconfigured system quotes tax-free with `configured: false`.
 */
final class UpsertTaxConfiguration
{
    use RecordsPricingMutation;

    public function __construct(private readonly Request $request) {}

    /**
     * @param  array<string, mixed>  $input
     * @return array{config: TaxConfiguration, created: bool}
     */
    public function handle(User $actor, array $input, ?TaxConfiguration $config = null): array
    {
        $created = $config === null;

        if ($config !== null) {
            $this->guardVersion((int) $config->version, $input['expected_version'] ?? null);
        }

        $mode = TaxMode::tryFrom((string) ($input['mode'] ?? ''))
            ?? throw new ApiException(422, 'MODE_INVALID', __('pricing.errors.MODE_INVALID'));

        $rate = $input['rate'] ?? ($mode === TaxMode::None ? '0' : null);
        // JSON ints are acceptable scalar forms; floats are refused (§05).
        $rate = is_int($rate) ? (string) $rate : $rate;

        if ($rate === null || ! is_string($rate) || ! preg_match('/^\d{1,3}(\.\d{1,2})?$/', $rate)) {
            // Fixed-precision string only — float tax rates are refused (§05/§21).
            throw new ApiException(422, 'RATE_INVALID', __('pricing.errors.RATE_INVALID'));
        }

        if (! Qty::isPositive($rate) && $mode !== TaxMode::None) {
            throw new ApiException(422, 'RATE_INVALID', __('pricing.errors.RATE_INVALID'));
        }

        if (Qty::cmp($rate, '100') > 0) {
            throw new ApiException(422, 'RATE_INVALID', __('pricing.errors.RATE_INVALID'));
        }

        $effectiveFrom = $input['effective_from'] ?? $config?->effective_from;
        $effectiveTo = $input['effective_to'] ?? $config?->effective_to ?? null;

        if ($effectiveFrom === null) {
            throw new ApiException(422, 'EFFECTIVE_FROM_REQUIRED', __('pricing.errors.EFFECTIVE_FROM_REQUIRED'));
        }

        if ($effectiveTo !== null && $effectiveTo <= $effectiveFrom) {
            throw new ApiException(422, 'WINDOW_INVALID', __('pricing.errors.WINDOW_INVALID'));
        }

        $isDefault = (bool) ($input['is_default'] ?? $config?->is_default ?? false);
        $isActive = (bool) ($input['is_active'] ?? $config?->is_active ?? true);

        if ($config === null) {
            $config = new TaxConfiguration;
            $config->created_by = $actor->id;
            $config->version = 1;
        }

        $config->fill([
            'name' => $input['name'] ?? $config->name,
            'mode' => $mode->value,
            'rate' => $rate,
            'currency' => config('lumex.pricing.currency', 'AMD'),
            'region' => $input['region'] ?? $config->region ?? null,
            'is_default' => $isDefault,
            'is_active' => $isActive,
            'effective_from' => $effectiveFrom,
            'effective_to' => $effectiveTo,
            'notes' => $input['notes'] ?? $config->notes,
        ]);

        DB::transaction(function () use ($actor, $config, $created, $isDefault, $isActive): void {
            if ($isDefault && $isActive) {
                // One active default: demote the previous under lock (§21).
                TaxConfiguration::query()
                    ->when($config->id !== null, fn ($q) => $q->whereKeyNot($config->id))
                    ->where('is_default', true)
                    ->where('is_active', true)
                    ->lockForUpdate()
                    ->get()
                    ->each(fn (TaxConfiguration $old): mixed => $old->forceFill(['is_default' => false])->save());
            }

            $config->updated_by = $actor->id;
            $config->save();

            if (! $created) {
                $this->bumpVersion($config);
            }
        });

        $config->refresh();

        $this->emit(
            $this->request,
            AuditEvent::TaxConfigurationUpdated,
            'tax_configuration.updated',
            'tax_configuration',
            (string) $config->id,
            [],
            $actor,
            changedFields: array_keys(collect($input)->except(['expected_version'])->all()),
            auditMeta: ['mode' => $config->mode->value, 'rate' => (string) $config->rate, 'created' => $created],
            version: (int) $config->version,
        );

        return ['config' => $config, 'created' => $created];
    }
}
