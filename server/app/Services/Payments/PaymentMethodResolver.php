<?php

namespace App\Services\Payments;

use App\Services\Settings\StoreSettingsService;

/**
 * ONE authoritative payment-method availability model — the payment twin of
 * {@see \App\Services\Delivery\DeliveryTariffResolver}.
 *
 * Before this resolver the same question ("may this shopper pay with this
 * method?") was answered from three different places:
 *
 *   1. the settings document `enabledPaymentMethods` — what the storefront
 *      rendered and what the admin Settings screen toggled;
 *   2. the env catalogue `config('lumex.orders.payment_methods')` — what the
 *      checkout accepted;
 *   3. the `payment_methods` table — what the customer payment self-service
 *      and the admin payments console listed.
 *
 * They could disagree, and an administrator toggling a method in Settings could
 * not change what the checkout accepted (a disconnected administrative
 * control).
 *
 * Canonical precedence:
 *   1. settings document `enabledPaymentMethods` — the owner-managed list the
 *      storefront renders. When it carries entries it is the ONLY truth.
 *   2. env fallback `config('lumex.orders.payment_methods')` — used only when
 *      the document does not carry the list at all, so an incomplete document
 *      can never take the checkout down.
 *
 * The `payment_methods` table stays the CATALOGUE: it carries the per-method
 * rules (currency, amount limits, compatible delivery methods, customer
 * eligibility, provider). It never decides whether a method is OFFERED.
 */
final class PaymentMethodResolver
{
    public function __construct(
        private readonly StoreSettingsService $settings,
    ) {}

    /**
     * The offered method codes, in the order the storefront renders them.
     *
     * @return list<string>
     */
    public function enabledCodes(): array
    {
        $codes = $this->documentCodes();

        if ($codes !== []) {
            return $codes;
        }

        return array_keys((array) config('lumex.orders.payment_methods', []));
    }

    /** True when the method is offered to shoppers right now. */
    public function isEnabled(string $code): bool
    {
        $code = trim($code);

        if ($code === '') {
            return false;
        }

        $codes = $this->documentCodes();

        if ($codes !== []) {
            return in_array($code, $codes, true);
        }

        $cfg = (array) config("lumex.orders.payment_methods.$code");

        return is_array($cfg) && (bool) ($cfg['enabled'] ?? false);
    }

    /** True when the method is processed online by a provider (§06/§11). */
    public function isOnline(string $code): bool
    {
        $cfg = (array) config("lumex.orders.payment_methods.$code");

        return (bool) ($cfg['online'] ?? false);
    }

    /**
     * The owner-managed list from the settings document (empty when the
     * document does not manage payment methods at all).
     *
     * @return list<string>
     */
    private function documentCodes(): array
    {
        $doc = $this->settings->document();

        $codes = array_values(array_filter(
            array_map(
                static fn (mixed $code): string => is_string($code) ? trim($code) : '',
                (array) ($doc['enabledPaymentMethods'] ?? []),
            ),
            static fn (string $code): bool => $code !== '',
        ));

        return array_values(array_unique($codes));
    }
}