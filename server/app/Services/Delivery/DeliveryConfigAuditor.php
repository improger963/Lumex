<?php

namespace App\Services\Delivery;

use App\Models\DeliveryMethod;
use App\Models\DeliveryRate;
use App\Services\Settings\StoreSettingsService;

/**
 * BUG-013 — delivery configuration conflict report.
 *
 * The settings document is the single authoritative tariff model, but three
 * historical sources still exist: the env catalogue (`config/lumex.php`) kept
 * as a fallback, and the V7 delivery-engine tables (zones/rates) which the
 * read-only oversight API exposes. When they disagree with the document the
 * report LISTS the disagreement — it never picks a winner and never overwrites
 * a commercial rate (§"report, do not silently choose"). Money is normalized
 * to AMD minor units so a major/minor mismatch can never masquerade as
 * agreement.
 */
final class DeliveryConfigAuditor
{
    /** AMD minor units per major unit — same scale as the tariff resolver. */
    private const MINOR_SCALE = 100;

    public function __construct(
        private readonly StoreSettingsService $settings,
    ) {}

    /**
     * @return array{checkedAt: string, conflicts: list<array<string, mixed>>}
     */
    public function audit(): array
    {
        $doc = $this->settings->document();
        $conflicts = [];

        $conflicts = array_merge(
            $conflicts,
            $this->settingsVersusConfig($doc),
            $this->settingsVersusEngine($doc),
        );

        return [
            'checkedAt' => now()->toIso8601String(),
            'conflicts' => $conflicts,
        ];
    }

    /**
     * Env catalogue vs the authoritative document, per configured method.
     *
     * @param  array<string, mixed>  $doc
     * @return list<array<string, mixed>>
     */
    private function settingsVersusConfig(array $doc): array
    {
        $catalogue = (array) config('lumex.orders.delivery_methods', []);
        $out = [];

        foreach ($catalogue as $methodId => $cfg) {
            $cfg = (array) $cfg;
            $row = $this->findMethod($doc, (string) $methodId);

            $this->compare(
                $out,
                (string) $methodId,
                'enabled',
                $row === null ? null : (bool) ($row['enabled'] ?? false),
                (bool) ($cfg['enabled'] ?? false),
            );

            $this->compare(
                $out,
                (string) $methodId,
                'fee_minor',
                $this->toMinor($row['cost'] ?? null),
                isset($cfg['cost_minor']) ? (int) $cfg['cost_minor'] : null,
            );

            $this->compare(
                $out,
                (string) $methodId,
                'free_above_minor',
                $this->toMinor($row['freeAbove'] ?? null),
                isset($cfg['free_above_minor']) ? (int) $cfg['free_above_minor'] : null,
            );
        }

        return $out;
    }

    /**
     * V7 delivery-engine tables vs the authoritative document. The engine rows
     * are deliberately data-entry work (§19-§22) — this only surfaces drift.
     *
     * @param  array<string, mixed>  $doc
     * @return list<array<string, mixed>>
     */
    private function settingsVersusEngine(array $doc): array
    {
        $out = [];
        $methods = DeliveryMethod::query()->get();

        foreach ($methods as $method) {
            $row = $this->findMethod($doc, (string) $method->code);
            if ($row === null) {
                continue; // The document has never heard of this method; not a conflict.
            }

            $this->compare(
                $out,
                (string) $method->code,
                'enabled',
                (bool) ($row['enabled'] ?? false),
                (bool) $method->is_active,
                source: 'delivery_engine',
            );

            $rates = DeliveryRate::query()
                ->where('delivery_method_id', $method->id)
                ->where('is_active', true)
                ->where('rate_type', 'fixed')
                ->orderBy('priority')
                ->get();

            foreach ($rates as $rate) {
                $this->compare(
                    $out,
                    (string) $method->code,
                    'fee_minor',
                    $this->toMinor($row['cost'] ?? null),
                    (int) $rate->amount_minor,
                    source: 'delivery_engine',
                );
                $this->compare(
                    $out,
                    (string) $method->code,
                    'free_above_minor',
                    $this->toMinor($row['freeAbove'] ?? null),
                    $rate->free_above_minor !== null ? (int) $rate->free_above_minor : null,
                    source: 'delivery_engine',
                );
            }
        }

        return $out;
    }

    /**
     * @param  list<array<string, mixed>>  $out
     */
    private function compare(array &$out, string $method, string $field, mixed $settingsValue, mixed $otherValue, string $source = 'config'): void
    {
        // Absent on either side is "not configured", not a conflict — the
        // resolver's fallback chain already handles it honestly.
        if ($settingsValue === null || $otherValue === null) {
            return;
        }

        if ((string) $settingsValue === (string) $otherValue) {
            return;
        }

        $out[] = [
            'scope' => $source === 'delivery_engine' ? 'settings_vs_delivery_engine' : 'settings_vs_config',
            'method' => $method,
            'field' => $field,
            'settings' => $settingsValue,
            $source === 'delivery_engine' ? 'deliveryEngine' : 'config' => $otherValue,
            'authoritative' => 'settings',
        ];
    }

    /**
     * @param  array<string, mixed>  $doc
     * @return array<string, mixed>|null
     */
    private function findMethod(array $doc, string $methodId): ?array
    {
        foreach ((array) ($doc['shippingMethods'] ?? []) as $row) {
            if (is_array($row) && ($row['id'] ?? null) === $methodId) {
                return $row;
            }
        }

        return null;
    }

    private function toMinor(mixed $major): ?int
    {
        return is_numeric($major) ? (int) round(((float) $major) * self::MINOR_SCALE) : null;
    }
}
