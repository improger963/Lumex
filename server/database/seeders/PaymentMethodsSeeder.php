<?php

namespace Database\Seeders;

use App\Models\PaymentMethod;
use Illuminate\Database\Seeder;

/**
 * Provisions the payment-method CATALOGUE (`payment_methods`).
 *
 * The table is the per-method rule book: kind (offline/online), the provider
 * that processes it, the currency, amount limits, compatible delivery methods
 * and customer eligibility. It was never seeded and has no write path, so the
 * customer payment self-service and the admin payments console listed nothing
 * at all — an empty administrative control.
 *
 * What decides whether a method is OFFERED is NOT this table: that is the
 * owner-managed settings document (`enabledPaymentMethods`), resolved by
 * {@see \App\Services\Payments\PaymentMethodResolver}. This seeder therefore
 * only describes the methods that exist.
 *
 * The labels are the same hy/ru copy the storefront renders
 * (`client/src/lib/constants.ts` → PAYMENT_METHODS), so the admin console and
 * the checkout show identical names.
 */
final class PaymentMethodsSeeder extends Seeder
{
    /** @var list<array<string, mixed>> */
    private const METHODS = [
        [
            'code' => 'cash_on_delivery',
            'kind' => 'offline',
            'provider' => 'cash',
            'name' => ['hy' => 'Կանխիկ առաքման ժամանակ', 'ru' => 'Наличными при доставке'],
            'instructions' => [
                'hy' => 'Վճարում առաքիչին կամ ստացման կետում',
                'ru' => 'Оплата курьеру или в пункте выдачи',
            ],
        ],
        [
            'code' => 'card_on_delivery',
            'kind' => 'offline',
            'provider' => 'cash',
            'name' => ['hy' => 'Քարտով առաքման ժամանակ', 'ru' => 'Картой при получении'],
            'instructions' => [
                'hy' => 'POS-տերմինալով առաքիչին կամ խանութում',
                'ru' => 'Через POS-терминал курьеру или в магазине',
            ],
        ],
        [
            'code' => 'bank_transfer',
            'kind' => 'offline',
            'provider' => 'bank_transfer',
            'name' => ['hy' => 'Բանկային փոխանցում', 'ru' => 'Банковский перевод'],
            'instructions' => [
                'hy' => 'Իրավաբանական և ֆիզիկական անձանց համար',
                'ru' => 'Для юридических и физических лиц',
            ],
        ],
        [
            'code' => 'idram',
            'kind' => 'online',
            'provider' => 'idram',
            'name' => ['hy' => 'Idram առցանց վճարում', 'ru' => 'Онлайн-оплата Idram'],
            'instructions' => [
                'hy' => 'Արագ և անվտանգ վճարում Idram դրամապանակով',
                'ru' => 'Быстрая оплата через кошелёк Idram',
            ],
        ],
        [
            'code' => 'telcell',
            'kind' => 'online',
            'provider' => 'telcell',
            'name' => ['hy' => 'Telcell Wallet', 'ru' => 'Telcell Wallet'],
            'instructions' => [
                'hy' => 'Առցանց վճարում Telcell հավելվածով',
                'ru' => 'Онлайн-оплата через приложение Telcell',
            ],
        ],
        [
            'code' => 'arca_online',
            'kind' => 'online',
            'provider' => 'arca_online',
            'name' => ['hy' => 'ArCa / Visa / Mastercard', 'ru' => 'ArCa / Visa / Mastercard'],
            'instructions' => [
                'hy' => 'Անվտանգ բանկային քարտով առցանց վճարում',
                'ru' => 'Безопасная онлайн-оплата банковской картой',
            ],
        ],
    ];

    public function run(): void
    {
        foreach (self::METHODS as $index => $method) {
            $model = PaymentMethod::query()->firstOrNew(['code' => $method['code']]);

            $model->fill([
                'kind' => $method['kind'],
                'provider' => $method['provider'],
                'name_hy' => $method['name'],
                'name_ru' => $method['name'],
                'instructions_hy' => $method['instructions'],
                'instructions_ru' => $method['instructions'],
                'is_active' => true,
                'display_order' => $index + 1,
                'currencies' => [config('lumex.orders.currency', 'AMD')],
                'compatible_delivery_methods' => [],
                'customer_eligibility' => [],
                'version' => 1,
            ]);

            $model->save();
        }
    }
}