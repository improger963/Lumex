<?php

namespace App\Services\Delivery;

use App\Services\Settings\StoreSettingsService;

/**
 * BUG-013 — ONE authoritative delivery tariff model.
 *
 * Before this resolver the checkout charged from `config/lumex.php` env knobs
 * while the storefront displayed fees from the settings document — two sources
 * that could (and did) disagree. The settings document (admin-managed, hy/ru
 * localized) is now the single management surface; `config/lumex.php` survives
 * only as a documented fallback so an incomplete document can never take the
 * checkout down (safe migration path, §"never silently overwrite").
 *
 * Canonical precedence — identical on the client (`lib/pricing.ts
 * calculateShippingCost`) and here:
 *   1. zone override      regions[regionId].shippingCost / .freeAbove
 *   2. method default     shippingMethods[methodId].cost / .freeAbove
 *   3. global fallback    freeShippingThreshold (free-shipping threshold only)
 *   4. env fallback       config('lumex.orders.delivery_methods.*') — minor units
 *
 * Settings money is AMD major units; the engine speaks minor units, so every
 * settings value is scaled by 100 at the boundary. Availability follows the
 * same rule: the document's `enabled` flag wins when the method exists there,
 * the config catalogue is the fallback. Pickup stays an independent method —
 * it is never forced onto the courier tariff path beyond its own cost (0).
 */
final class DeliveryTariffResolver
{
    /** AMD minor units per major unit — same scale the config knobs use. */
    private const MINOR_SCALE = 100;

    public function __construct(
        private readonly StoreSettingsService $settings,
    ) {}

    /**
     * @return array{
     *     method: string,
     *     enabled: bool,
     *     courier: bool,
     *     fee_minor: int,
     *     free_above_minor: int,
     *     fee_source: string,
     *     threshold_source: string,
     * }
     */
    public function forMethod(?string $methodId, ?string $regionId = null): array
    {
        $methodId = (string) $methodId;

        if ($methodId === '') {
            // No method selected — nothing is enabled, charged, or couriered.
            return [
                'method' => '', 'enabled' => false, 'courier' => false,
                'fee_minor' => 0, 'free_above_minor' => 0,
                'fee_source' => 'none', 'threshold_source' => 'none',
            ];
        }

        $doc = $this->settings->document();

        $methods = $this->methodRows($doc);
        $row = $this->find($methods, $methodId);
        $region = $this->findRegion($doc, $regionId);
        $cfg = (array) config("lumex.orders.delivery_methods.$methodId");

        $enabled = $row !== null
            ? (bool) ($row['enabled'] ?? false)
            : (bool) ($cfg['enabled'] ?? false);

        // Courier-ness is structural (it drives the address requirement), so
        // the config catalogue stays its home; a method the config has never
        // heard of is a courier unless it is the well-known pickup id.
        $courier = array_key_exists('courier', $cfg)
            ? (bool) $cfg['courier']
            : $methodId !== 'pickup';

        [$feeMinor, $feeSource] = $this->resolveFee($row, $region, $cfg);
        [$freeAboveMinor, $thresholdSource] = $this->resolveFreeAbove($row, $region, $doc, $cfg);

        if (! $courier) {
            // Pickup (and any non-courier method) never charges a fee — its own
            // configured cost is already 0 and stays untouched in the document.
            $feeMinor = 0;
            $feeSource = 'non_courier';
        }

        return [
            'method' => $methodId,
            'enabled' => $enabled,
            'courier' => $courier,
            'fee_minor' => $feeMinor,
            'free_above_minor' => $freeAboveMinor,
            'fee_source' => $feeSource,
            'threshold_source' => $thresholdSource,
        ];
    }

    public function isEnabled(string $methodId): bool
    {
        return $this->forMethod($methodId)['enabled'];
    }

    public function isCourier(string $methodId): bool
    {
        return $this->forMethod($methodId)['courier'];
    }

    /**
     * @param  array<int, array<string, mixed>>  $methods
     * @return array<string, mixed>|null
     */
    private function find(array $methods, string $methodId): ?array
    {
        foreach ($methods as $row) {
            if (is_array($row) && ($row['id'] ?? null) === $methodId) {
                return $row;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $doc
     * @return array<string, mixed>|null
     */
    private function findRegion(array $doc, ?string $regionId): ?array
    {
        if ($regionId === null || $regionId === '') {
            return null;
        }

        foreach ((array) ($doc['regions'] ?? []) as $row) {
            if (is_array($row) && ($row['id'] ?? null) === $regionId) {
                return $row;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $doc
     * @return array<int, array<string, mixed>>
     */
    private function methodRows(array $doc): array
    {
        return array_values(array_filter(
            (array) ($doc['shippingMethods'] ?? []),
            static fn (mixed $row): bool => is_array($row),
        ));
    }

    /**
     * @param  array<string, mixed>|null  $row
     * @param  array<string, mixed>|null  $region
     * @param  array<string, mixed>  $cfg
     * @return array{int, string} [fee_minor, source]
     */
    private function resolveFee(?array $row, ?array $region, array $cfg): array
    {
        if ($region !== null && isset($region['shippingCost']) && is_numeric($region['shippingCost'])) {
            return [(int) round(((float) $region['shippingCost']) * self::MINOR_SCALE), 'settings_region'];
        }

        if ($row !== null && isset($row['cost']) && is_numeric($row['cost'])) {
            return [(int) round(((float) $row['cost']) * self::MINOR_SCALE), 'settings_method'];
        }

        return [(int) ($cfg['cost_minor'] ?? 0), 'config'];
    }

    /**
     * @param  array<string, mixed>|null  $row
     * @param  array<string, mixed>|null  $region
     * @param  array<string, mixed>  $doc
     * @param  array<string, mixed>  $cfg
     * @return array{int, string} [free_above_minor, source]
     */
    private function resolveFreeAbove(?array $row, ?array $region, array $doc, array $cfg): array
    {
        if ($region !== null && isset($region['freeAbove']) && is_numeric($region['freeAbove'])) {
            return [(int) round(((float) $region['freeAbove']) * self::MINOR_SCALE), 'settings_region'];
        }

        if ($row !== null && isset($row['freeAbove']) && is_numeric($row['freeAbove'])) {
            return [(int) round(((float) $row['freeAbove']) * self::MINOR_SCALE), 'settings_method'];
        }

        if (isset($doc['freeShippingThreshold']) && is_numeric($doc['freeShippingThreshold'])) {
            return [(int) round(((float) $doc['freeShippingThreshold']) * self::MINOR_SCALE), 'settings_global'];
        }

        return [(int) ($cfg['free_above_minor'] ?? 0), 'config'];
    }
}
