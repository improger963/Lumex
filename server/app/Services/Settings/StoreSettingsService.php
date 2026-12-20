<?php

namespace App\Services\Settings;

use App\Enums\AuditEvent;
use App\Enums\Permission;
use App\Enums\TaxMode;
use App\Events\EngagementEvent;
use App\Exceptions\ApiException;
use App\Models\StoreSetting;
use App\Models\TaxConfiguration;
use App\Models\User;
use App\Services\Delivery\DeliveryTariffResolver;
use App\Support\CatalogCache;
use App\Support\PricingCache;
use App\Support\SiteContentCache;
use Illuminate\Support\Facades\DB;

/**
 * The single authority for the store settings document.
 *
 * Everything the browser used to compute here now happens server-side (§4):
 * the finance normalization clamps, the VAT mirror rule (`taxMode !== 'vat'`
 * ⇒ the store-facing VAT is 0) and the optimistic-version conflict. The client
 * sends the document and renders what comes back; it no longer decides anything.
 *
 * Two hard rules hold:
 *   1. Cost and margin inputs are admin-only. `publicView()` strips `finance`
 *      and `defaultMarkupPercent` so a storefront request can never leak them.
 *   2. Tax stays in one place. When the owner's finance tax mode/rate change,
 *      the active default TaxConfiguration is updated to match, because that row
 *      (not this document) is what PricingEngine's TaxResolver quotes with. A
 *      missing configuration is never created here — an unverified rate is not
 *      invented (V5 §21).
 */
final class StoreSettingsService
{
    /** Shipping-method keys the owner costs out. Mirrors DEFAULT_FINANCE_SETTINGS. */
    private const SHIPPING_COST_KEYS = ['yerevan_courier', 'regions_courier', 'pickup', 'courier'];

    /** Payment-method keys carrying a processing fee. Mirrors DEFAULT_FINANCE_SETTINGS. */
    private const PAYMENT_FEE_KEYS = [
        'cash_on_delivery', 'card_on_delivery', 'bank_transfer', 'idram', 'telcell', 'arca_online',
    ];

    private const TAX_MODES = ['vat', 'turnover', 'none'];

    /**
     * BUG-011: day abbreviations used to generate the storefront hours text.
     * Indexed by JS getDay() numbering (Sunday = 0) so the generator and the
     * admin schedule editor agree. Same labels the client uses for the schedule
     * toggles (comm.settings.days.*), keeping hy/ru copy consistent.
     */
    private const HOURS_DAY_ABBREVIATIONS = [
        'hy' => ['Կիր', 'Երկ', 'Երք', 'Չոր', 'Հնգ', 'Ուրբ', 'Շբթ'],
        'ru' => ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
    ];

    /** @return array<string, mixed> the full document (admin shape) */
    public function document(): array
    {
        $row = $this->row();

        return $this->hydrate($row->data);
    }

    /**
     * Storefront-safe projection: identity, contact, regions, shipping/payment
     * availability, delivery and thresholds — never cost inputs.
     *
     * @return array<string, mixed>
     */
    public function publicView(): array
    {
        $doc = $this->document();
        unset($doc['finance'], $doc['defaultMarkupPercent']);

        return $doc;
    }

    /**
     * Saves the store settings form.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function updateStore(array $payload, User $actor, ?int $expectedVersion = null): array
    {
        $markup = $payload['defaultMarkupPercent'] ?? null;

        return $this->mutate($actor, $expectedVersion, function (array $previous) use ($payload, $markup): array {
            $next = $payload;
            unset($next['expectedVersion'], $next['version'], $next['updatedAt']);
            $next = array_merge($previous, $next);
            if (array_key_exists('pickupEnabled', $payload)) {
                foreach ($next['shippingMethods'] as &$method) {
                    if ($method['id'] === 'pickup') {
                        $method['enabled'] = (bool) $payload['pickupEnabled'];
                    }
                }
                unset($method);
            }
            unset($next['pickupEnabled']);
            if (isset($payload['regions'])) {
                $oldZones = array_column($previous['regions'], null, 'id');
                foreach ($next['regions'] as &$zone) {
                    $old = $oldZones[$zone['id']] ?? null;
                    unset($zone['legacyTariffs']);
                    // A zone edit deliberately replaces its inherited tariffs. An
                    // unrelated save must preserve even legacy cross-method quotes.
                    if ($old && isset($old['legacyTariffs'])
                        && (float) $zone['shippingCost'] === (float) $old['shippingCost']
                        && (float) ($zone['freeAbove'] ?? -1) === (float) $old['freeAbove']) {
                        $zone['legacyTariffs'] = $old['legacyTariffs'];
                    }
                }
                unset($zone);
            }
            $next = $this->projectDeliveryZones($next);
            // Prune dependent overrides by ID, including when the final zone is removed.
            $ids = array_column($next['regions'], 'id');
            foreach ($next['shippingMethods'] as &$method) {
                if (isset($method['regionTransitDays'])) {
                    $method['regionTransitDays'] = array_intersect_key($method['regionTransitDays'], array_flip($ids));
                }
            }
            unset($method);

            // BUG-011: the structured schedule is the only editable hours knob —
            // the hy/ru text the storefront renders is generated from it on every
            // save, so a stale hand-typed string can never survive an edit.
            $derivedHours = $this->deriveWorkingHoursText($next['communication']['businessHours'] ?? null);
            if ($derivedHours !== null) {
                $next['workingHours'] = $derivedHours;
            }

            // 0–500 stays a hard refusal (not a silent clamp): the form has no
            // business accepting a markup the owner did not type. Same code the
            // storefront already special-cases.
            if ($markup !== null && (! is_numeric($markup) || $markup < 0 || $markup > 500)) {
                throw new ApiException(400, 'INVALID_MARKUP', 'Default markup must be between 0 and 500');
            }
            $next['defaultMarkupPercent'] = $markup === null
                ? ($previous['defaultMarkupPercent'] ?? 50)
                : (float) $markup;

            // The store form does not own the finance block; dropping it would
            // silently zero every profit KPI. When it does send one, it is
            // normalized against the VAT rate on the same form.
            if (isset($payload['finance']) && is_array($payload['finance'])) {
                $next['finance'] = $this->normalizeFinance($payload['finance'], $next['vatRate'] ?? null);
            } else {
                $next['finance'] = array_key_exists('finance', $previous)
                    ? $this->normalizeFinance($previous['finance'], $previous['vatRate'] ?? null)
                    : $this->normalizeFinance(null, $previous['vatRate'] ?? null);
            }

            return $next;
        }, AuditEvent::StoreSettingsUpdated, 'settings.changed', Permission::SETTINGS, ['store'],
            adminOnly: false,
            changedFieldsWhen: static fn (array $previous, array $next): array => self::storeChangedFields($previous, $next));
    }

    /**
     * Which storefront caches a store-settings save invalidated.
     *
     * `freeShippingThreshold` and the whole `delivery` block feed the delivery promise
     * engine, so a change there must also raise the client's `deliveryChanged` domain.
     * Everything else is copy and contact detail, which `settingsChanged` alone covers.
     *
     * @param  array<string, mixed>  $previous
     * @param  array<string, mixed>  $next
     * @return list<string>
     */
    private static function storeChangedFields(array $previous, array $next): array
    {
        $fields = ['store', 'freeShippingThreshold'];

        // BUG-013: the tariff resolver charges from the settings document, so
        // zone rates and method tariffs move the delivery domain exactly like
        // the threshold and schedule blocks do (BUG-004/BUG-008 invalidation).
        $moved = (string) ($previous['freeShippingThreshold'] ?? '') !== (string) ($next['freeShippingThreshold'] ?? '')
            || serialize($previous['delivery'] ?? null) !== serialize($next['delivery'] ?? null)
            || serialize($previous['regions'] ?? null) !== serialize($next['regions'] ?? null)
            || serialize($previous['shippingMethods'] ?? null) !== serialize($next['shippingMethods'] ?? null);

        return $moved ? [...$fields, 'delivery'] : $fields;
    }

    /**
     * Saves the owner's cost / tax / margin inputs.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function updateFinance(array $payload, User $actor): array
    {
        return $this->mutate($actor, null, function (array $previous) use ($payload): array {
            $finance = $this->normalizeFinance($payload, $previous['vatRate'] ?? null);
            $finance['updatedAt'] = now()->toIso8601String();

            // One source of truth for VAT: the order rate mirrors the finance
            // mode, and turnover/none legitimately mean "no VAT line".
            return array_merge($previous, [
                'finance' => $finance,
                'vatRate' => $finance['taxMode'] === 'vat' ? $finance['vatRate'] : 0,
            ]);
        }, AuditEvent::FinanceSettingsUpdated, 'settings.changed', Permission::FINANCE, ['finance', 'vatRate']);
    }

    /**
     * Rebuilds a complete, NaN-free finance block from partial owner input.
     *
     * @param  array<string, mixed>|null  $input
     * @return array<string, mixed>
     */
    public function normalizeFinance(?array $input, mixed $legacyVatRate): array
    {
        $defaults = $this->financeDefaults();
        $fallbackVat = is_numeric($legacyVatRate) ? (float) $legacyVatRate : $defaults['vatRate'];

        $shipping = $defaults['shippingCostToUs'];
        foreach (self::SHIPPING_COST_KEYS as $key) {
            $shipping[$key] = $this->clamp(
                $input['shippingCostToUs'][$key] ?? null,
                0,
                1_000_000,
                $shipping[$key],
            );
        }

        $payment = $defaults['paymentFeePercent'];
        foreach (self::PAYMENT_FEE_KEYS as $key) {
            $payment[$key] = $this->clamp(
                $input['paymentFeePercent'][$key] ?? null,
                0,
                100,
                $payment[$key],
            );
        }

        $fixed = [];
        foreach ((array) ($input['fixedMonthlyCosts'] ?? []) as $row) {
            if (! is_array($row) || ! isset($row['id']) || ! is_string($row['id'])) {
                continue;
            }
            $fixed[] = [
                'id' => $row['id'],
                'name' => [
                    'hy' => (string) ($row['name']['hy'] ?? ''),
                    'ru' => (string) ($row['name']['ru'] ?? ''),
                ],
                'amount' => $this->clamp($row['amount'] ?? null, 0, 100_000_000, 0),
            ];
        }

        $mode = in_array($input['taxMode'] ?? null, self::TAX_MODES, true)
            ? $input['taxMode']
            : $defaults['taxMode'];

        return [
            'taxMode' => $mode,
            'vatRate' => $this->clamp($input['vatRate'] ?? null, 0, 100, $fallbackVat),
            'turnoverTaxRate' => $this->clamp(
                $input['turnoverTaxRate'] ?? null, 0, 100, $defaults['turnoverTaxRate'],
            ),
            'shippingCostToUs' => $shipping,
            'packagingCostPerOrder' => $this->clamp(
                $input['packagingCostPerOrder'] ?? null, 0, 1_000_000, $defaults['packagingCostPerOrder'],
            ),
            'paymentFeePercent' => $payment,
            'acquisitionCostMode' => ($input['acquisitionCostMode'] ?? null) === 'monthly' ? 'monthly' : 'per_order',
            'acquisitionCostPerOrder' => $this->clamp(
                $input['acquisitionCostPerOrder'] ?? null, 0, 10_000_000, $defaults['acquisitionCostPerOrder'],
            ),
            'monthlyAdSpend' => $this->clamp($input['monthlyAdSpend'] ?? null, 0, 1_000_000_000, 0),
            'fixedMonthlyCosts' => $fixed,
            'targetMarginPercent' => $this->clamp(
                $input['targetMarginPercent'] ?? null, 0, 100, $defaults['targetMarginPercent'],
            ),
            'minProductMarginPercent' => $this->clamp(
                $input['minProductMarginPercent'] ?? null, 0, 100, $defaults['minProductMarginPercent'],
            ),
            'returnsAllowancePercent' => $this->clamp(
                $input['returnsAllowancePercent'] ?? null, 0, 100, $defaults['returnsAllowancePercent'],
            ),
        ];
    }

    /**
     * @param  callable(array<string, mixed>): array<string, mixed>  $mutator
     * @param  list<string>  $changedFields
     * @param  (callable(array<string, mixed>, array<string, mixed>): list<string>)|null  $changedFieldsWhen
     * @return array<string, mixed>
     */
    private function mutate(
        User $actor,
        ?int $expectedVersion,
        callable $mutator,
        AuditEvent $audit,
        string $broadcastType,
        ?string $permission,
        array $changedFields,
        bool $adminOnly = true,
        ?callable $changedFieldsWhen = null,
    ): array {
        $updated = DB::transaction(function () use ($expectedVersion, $mutator): array {
            $row = StoreSetting::query()
                ->where('group_key', StoreSetting::GROUP_STORE)
                ->lockForUpdate()
                ->first();

            if ($row === null) {
                $row = StoreSetting::query()->create([
                    'group_key' => StoreSetting::GROUP_STORE,
                    'data' => $this->defaultDocument(),
                    'version' => 1,
                ]);
            }

            $previous = $this->hydrate($row->data ?? []);

            if ($expectedVersion !== null && $expectedVersion !== ($previous['version'] ?? 1)) {
                throw new ApiException(409, 'VERSION_CONFLICT', __('catalog.errors.VERSION_CONFLICT'));
            }

            $next = $mutator($previous);
            $next['version'] = (int) ($previous['version'] ?? 1) + 1;
            $next['updatedAt'] = now()->toIso8601String();

            $row->forceFill(['data' => $next, 'version' => $next['version']])->save();

            $this->syncTaxConfiguration($next);

            return [$previous, $next];
        });

        [$previous, $next] = $updated;

        // A caller that needs to know what actually moved asks for a resolver instead of
        // claiming every field changed on every save.
        if ($changedFieldsWhen !== null) {
            $changedFields = $changedFieldsWhen($previous, $next);
        }

        // Every commercial knob moved: price quotes, catalog availability and the
        // storefront content cache must all stop serving pre-edit values. Families are
        // enumerated because CatalogCache keys each one separately — an unknown name
        // silently falls back to the product counter and leaves search serving stale
        // free-shipping chips.
        app(PricingCache::class)->forgetFamilies(PricingCache::FAMILY_PRICE, PricingCache::FAMILY_QUOTE);
        $catalog = app(CatalogCache::class);

        foreach (['product', 'search', 'filters', 'availability', 'lowstock'] as $family) {
            $catalog->forgetFamily($family);
        }
        app(SiteContentCache::class)->forgetPublic();

        event(new EngagementEvent(
            audit: $audit,
            broadcastType: $broadcastType,
            entityIds: ['default'],
            actor: $actor,
            targetType: 'settings',
            targetId: 'default',
            hint: ($adminOnly ? ['adminOnly' => true] : ['publicSafe' => true]) + ['changedFields' => $changedFields],
            changedFields: $changedFields,
            version: (int) $next['version'],
            adminOnly: $adminOnly,
            auditMeta: [
                'permission' => $permission,
                'before' => array_intersect_key($previous, array_flip([
                    'vatRate', 'freeShippingThreshold', 'defaultMarkupPercent', 'version',
                ])),
                'after' => array_intersect_key($next, array_flip([
                    'vatRate', 'freeShippingThreshold', 'defaultMarkupPercent', 'version',
                ])),
            ],
        ));

        return $next;
    }

    /**
     * Keeps the engine's tax authority and the owner's finance screen in agreement.
     * Updates only; never creates a configuration with an unverified rate.
     *
     * @param  array<string, mixed>  $doc
     */
    private function syncTaxConfiguration(array $doc): void
    {
        $finance = $doc['finance'] ?? null;
        if (! is_array($finance)) {
            return;
        }

        $target = TaxConfiguration::query()->where('is_default', true)->orderByDesc('id')->first();
        if ($target === null) {
            return;
        }

        $mode = match ($finance['taxMode']) {
            'turnover' => TaxMode::Turnover,
            'none' => TaxMode::None,
            default => TaxMode::VatInclusive,
        };
        $rate = number_format((float) $finance['vatRate'], 2, '.', '');

        if ($target->mode === $mode && (float) $target->rate === (float) $rate) {
            return;
        }

        $target->forceFill([
            'mode' => $mode,
            'rate' => $rate,
            'version' => (int) $target->version + 1,
        ])->save();
    }

    /** @return array<string, mixed> */
    private function hydrate(array $doc): array
    {
        $defaults = $this->defaultDocument();
        $merged = $this->mergeStored($defaults, array_diff_key($doc, ['version' => 1, 'updatedAt' => 1]));
        $merged['version'] = (int) ($doc['version'] ?? 1);
        $merged['updatedAt'] = $doc['updatedAt'] ?? ($defaults['updatedAt'] ?? now()->toIso8601String());

        // An absent finance block still resolves to the shipped defaults so the
        // profit screens never divide by an undefined input.
        $merged['finance'] = $this->normalizeFinance(
            $doc['finance'] ?? null,
            $merged['vatRate'] ?? $defaults['vatRate'],
        );

        // BUG-011: the storefront hours text is a projection of the schedule,
        // never a second store of truth. Deriving on read migrates any legacy
        // hand-typed `workingHours` value safely: the schedule (which always
        // resolves to the shipped defaults) wins, and a malformed or absent
        // schedule leaves the stored text untouched instead of blanking it.
        $derivedHours = $this->deriveWorkingHoursText($merged['communication']['businessHours'] ?? null);
        if ($derivedHours !== null) {
            $merged['workingHours'] = $derivedHours;
        }

        // BUG-010: the stored socialLinks block is the owner's complete intent —
        // the same rule lists already follow. The recursive merge above would
        // otherwise resurrect the shipped demo URLs on every read whenever a
        // platform key was dropped, so a cleared profile could never disappear
        // from the storefront. A document that carries no block at all (legacy
        // rows) still resolves to the defaults.
        if (array_key_exists('socialLinks', $doc) && is_array($doc['socialLinks'])) {
            $stored = $doc['socialLinks'];
            $merged['socialLinks'] = [
                'instagram' => (string) ($stored['instagram'] ?? ''),
                'facebook' => (string) ($stored['facebook'] ?? ''),
                'telegram' => (string) ($stored['telegram'] ?? ''),
            ];
        }

        return $this->projectDeliveryZones($merged);
    }

    /**
     * Materialize missing zone fields from the existing resolver, without DB writes.
     * Legacy method/global money stays frozen as a compatibility fallback for old
     * sessions without a region; the admin edits only complete zone rows now.
     */
    private function projectDeliveryZones(array $doc): array
    {
        $methods = array_column($doc['shippingMethods'] ?? [], null, 'id');
        foreach ($doc['regions'] as &$zone) {
            $methodId = $zone['methodId'] ?? ($zone['id'] === 'yerevan' ? 'yerevan_courier' : 'regions_courier');
            $tariff = DeliveryTariffResolver::forDocument($doc, $methodId, $zone['id']);
            // Preserve inherited values for old sessions using another courier.
            // These are read-only compatibility snapshots, not editable tariffs.
            if (! isset($zone['shippingCost']) || ! isset($zone['freeAbove'])) {
                foreach (array_unique([...array_keys($methods), ...array_keys((array) config('lumex.orders.delivery_methods'))]) as $legacyMethod) {
                    $legacy = DeliveryTariffResolver::forDocument($doc, $legacyMethod, $zone['id']);
                    if ($legacy['courier'] && ($legacy['fee_minor'] !== $tariff['fee_minor'] || $legacy['free_above_minor'] !== $tariff['free_above_minor'])) {
                        $zone['legacyTariffs'][$legacyMethod] = [
                            'shippingCost' => $legacy['fee_minor'] / 100,
                            'freeAbove' => $legacy['free_above_minor'] / 100,
                        ];
                    }
                }
            }
            $zone['methodId'] = $methodId;
            $zone['enabled'] = $zone['enabled'] ?? $tariff['enabled'];
            $zone['shippingCost'] = $tariff['fee_minor'] / 100;
            $zone['freeAbove'] = $tariff['free_above_minor'] / 100;
            $zone['transitDays'] = $zone['transitDays']
                ?? $methods[$methodId]['regionTransitDays'][$zone['id']]
                ?? $methods[$methodId]['transitDays']
                ?? ($methodId === 'yerevan_courier' ? ['min' => 0, 'max' => 1] : ['min' => 1, 'max' => 3]);
            $range = $zone['transitDays'];
            $days = $range['min'] === $range['max'] ? (string) $range['min'] : $range['min'].'–'.$range['max'];
            $zone['description'] = ['hy' => $days.' աշխ. օր', 'ru' => $days.' раб. дн.'];
        }
        unset($zone);

        return $doc;
    }

    /**
     * BUG-011: builds the localized "days HH:MM–HH:MM" storefront text from the
     * authoritative structured schedule (opening time, closing time, working
     * days, timezone). A contiguous run of days renders as a range
     * ("Երկ–Շբթ 09:00–19:00"), scattered days as a list; the timezone stays
     * metadata (the text never carried it, and consumers render local store
     * time). Returns null for an absent or malformed schedule so callers keep
     * whatever text they already have — generation never destroys data.
     *
     * @return array{hy: string, ru: string}|null
     */
    private function deriveWorkingHoursText(mixed $schedule): ?array
    {
        if (! is_array($schedule)) {
            return null;
        }

        $timePattern = '/^([01]?\d|2[0-3]):[0-5]\d$/';
        $start = trim((string) ($schedule['start'] ?? ''));
        $end = trim((string) ($schedule['end'] ?? ''));

        if (! preg_match($timePattern, $start) || ! preg_match($timePattern, $end)) {
            return null;
        }

        $days = [];
        foreach ((array) ($schedule['workDays'] ?? []) as $day) {
            if (! is_numeric($day)) {
                continue;
            }
            $day = (int) $day;
            if ($day >= 0 && $day <= 6) {
                $days[$day] = true;
            }
        }
        $days = array_keys($days);
        sort($days);

        if ($days === []) {
            return null;
        }

        $contiguous = count($days) > 1 && (count($days) - 1 === $days[count($days) - 1] - $days[0]);

        // Display order Monday..Sunday for the scattered-day list; a contiguous
        // range reads first–last ascending (Sunday-only lists never occur here
        // because the admin editor keeps at least one day).
        $displayOrder = [1, 2, 3, 4, 5, 6, 0];
        $ordered = array_values(array_filter(
            $displayOrder,
            static fn (int $d): bool => in_array($d, $days, true),
        ));

        $range = [];
        $list = [];
        foreach (self::HOURS_DAY_ABBREVIATIONS as $locale => $abbreviations) {
            $range[$locale] = $contiguous
                ? $abbreviations[$days[0]].'–'.$abbreviations[$days[count($days) - 1]]
                : implode(', ', array_map(static fn (int $d): string => $abbreviations[$d], $ordered));
            $list[$locale] = $range[$locale].' '.$start.'–'.$end;
        }

        return [
            'hy' => $list['hy'],
            'ru' => $list['ru'],
        ];
    }

    /**
     * Layers the stored document over the shipped defaults.
     *
     * Associative blocks merge recursively so the defaults stay the floor for
     * any key the document does not carry. List arrays, however, are replaced
     * wholesale: {@see array_replace_recursive()} merges lists index-by-index,
     * which resurrected the default tail whenever an admin deleted a row
     * (deleting the last region brought it back on every read, deleting a
     * middle one shifted ids over the wrong rows and duplicated the tail).
     * A stored list — including an empty one — IS the owner's intent.
     *
     * @param  array<string, mixed>  $defaults
     * @param  array<string, mixed>  $doc
     * @return array<string, mixed>
     */
    private function mergeStored(array $defaults, array $doc): array
    {
        foreach ($doc as $key => $value) {
            $current = $defaults[$key] ?? null;

            if (
                is_array($value)
                && ! array_is_list($value)
                && is_array($current)
                && ! array_is_list($current)
            ) {
                $defaults[$key] = $this->mergeStored($current, $value);

                continue;
            }

            $defaults[$key] = $value;
        }

        return $defaults;
    }

    private function row(): StoreSetting
    {
        $row = StoreSetting::query()->where('group_key', StoreSetting::GROUP_STORE)->first();

        return $row ?? StoreSetting::query()->create([
            'group_key' => StoreSetting::GROUP_STORE,
            'data' => $this->defaultDocument(),
            'version' => 1,
        ]);
    }

    /** @return array<string, mixed> */
    private function defaultDocument(): array
    {
        return $this->decoded()['store'];
    }

    /** @return array<string, mixed> */
    private function financeDefaults(): array
    {
        return $this->decoded()['finance'];
    }

    /** @return array{store: array<string, mixed>, finance: array<string, mixed>} */
    private function decoded(): array
    {
        $path = database_path('seeders/data/store_settings_defaults.json');

        /** @var array{store: array<string, mixed>, finance: array<string, mixed>} $data */
        $data = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

        return $data;
    }

    private function clamp(mixed $value, float $min, float $max, float $fallback): float
    {
        if (! is_numeric($value) || ! is_finite((float) $value)) {
            return $fallback;
        }

        return min($max, max($min, (float) $value));
    }
}
