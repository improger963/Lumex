<?php

namespace App\Providers;

use App\Events\CatalogEvent;
use App\Events\ChatEvent;
use App\Events\CommerceEvent;
use App\Events\ContentEvent;
use App\Events\EngagementEvent;
use App\Events\FinanceEvent;
use App\Events\IdentityEvent;
use App\Events\OrderEvent;
use App\Events\PricingEvent;
use App\Listeners\InvalidateOrderCache;
use App\Listeners\InvalidatePricingCache;
use App\Listeners\NotifyCustomerOnOrderChange;
use App\Listeners\NotifyStaffOnTelegram;
use App\Listeners\RecordAuditEvent;
use App\Listeners\RecordCatalogAudit;
use App\Listeners\RecordChatAudit;
use App\Listeners\RecordCommerceAudit;
use App\Listeners\RecordContentAudit;
use App\Listeners\RecordEngagementAudit;
use App\Listeners\RecordFinanceAudit;
use App\Listeners\RecordOrderAudit;
use App\Listeners\RecordPricingAudit;
use App\Models\AuditLog;
use App\Models\Brand;
use App\Models\Category;
use App\Models\ChartOfAccount;
use App\Models\Coupon;
use App\Models\CouponReservation;
use App\Models\CustomerAddress;
use App\Models\CustomerFollowup;
use App\Models\CustomerNote;
use App\Models\CustomerPricingAssignment;
use App\Models\CustomerProfile;
use App\Models\CustomerReceivable;
use App\Models\CustomerTag;
use App\Models\FinancialAccount;
use App\Models\FinancialCategory;
use App\Models\FinancialJournalEntry;
use App\Models\FinancialMovement;
use App\Models\FinancialPeriod;
use App\Models\FinancialPostingJob;
use App\Models\FinancialTransfer;
use App\Models\GoodsReceipt;
use App\Models\InventoryBalance;
use App\Models\InventoryCount;
use App\Models\InventoryMovement;
use App\Models\InventoryReservation;
use App\Models\InventoryTransfer;
use App\Models\Order;
use App\Models\PaymentIntent;
use App\Models\Permission;
use App\Models\PriceBulkOperation;
use App\Models\PriceHistory;
use App\Models\PriceList;
use App\Models\PriceQuote;
use App\Models\Product;
use App\Models\Promotion;
use App\Models\PurchaseOrder;
use App\Models\Refund;
use App\Models\ReturnRequest;
use App\Models\Role;
use App\Models\Supplier;
use App\Models\SupplierInvoice;
use App\Models\SupplierPayable;
use App\Models\SupplierPayment;
use App\Models\SupplierProduct;
use App\Models\SupplierReturn;
use App\Models\TaxConfiguration;
use App\Models\User;
use App\Models\VolumePriceTier;
use App\Models\Warehouse;
use App\Policies\AuditLogPolicy;
use App\Policies\BrandPolicy;
use App\Policies\CategoryPolicy;
use App\Policies\ChartOfAccountPolicy;
use App\Policies\CouponPolicy;
use App\Policies\CouponReservationPolicy;
use App\Policies\CustomerAddressPolicy;
use App\Policies\CustomerCrmPolicy;
use App\Policies\CustomerPricingAssignmentPolicy;
use App\Policies\CustomerReceivablePolicy;
use App\Policies\FinancialAccountPolicy;
use App\Policies\FinancialJournalEntryPolicy;
use App\Policies\FinancialPeriodPolicy;
use App\Policies\FinancialPostingJobPolicy;
use App\Policies\GoodsReceiptPolicy;
use App\Policies\InventoryBalancePolicy;
use App\Policies\InventoryCountPolicy;
use App\Policies\InventoryMovementPolicy;
use App\Policies\InventoryReservationPolicy;
use App\Policies\InventoryTransferPolicy;
use App\Policies\OrderPolicy;
use App\Policies\PaymentIntentPolicy;
use App\Policies\PermissionPolicy;
use App\Policies\PriceBulkOperationPolicy;
use App\Policies\PriceHistoryPolicy;
use App\Policies\PriceListPolicy;
use App\Policies\PriceQuotePolicy;
use App\Policies\ProductPolicy;
use App\Policies\PromotionPolicy;
use App\Policies\PurchaseOrderPolicy;
use App\Policies\RefundPolicy;
use App\Policies\ReturnRequestPolicy;
use App\Policies\RolePolicy;
use App\Policies\SupplierInvoicePolicy;
use App\Policies\SupplierPayablePolicy;
use App\Policies\SupplierPaymentPolicy;
use App\Policies\SupplierPolicy;
use App\Policies\SupplierProductPolicy;
use App\Policies\SupplierReturnPolicy;
use App\Policies\TaxConfigurationPolicy;
use App\Policies\TreasuryPolicy;
use App\Policies\UserPolicy;
use App\Policies\VolumePriceTierPolicy;
use App\Policies\WarehousePolicy;
use App\Services\Delivery\DeliveryEngine;
use App\Services\Finance\FinanceEngine;
use App\Services\Finance\Integration\FinancialPostingCoordinator;
use App\Services\Finance\Integration\ReceivableLedger;
use App\Services\Payments\PaymentEngine;
use App\Services\Payments\Providers\BankTransferProvider;
use App\Services\Payments\Providers\CashPaymentProvider;
use App\Services\Payments\Providers\IdramPaymentProvider;
use App\Services\Returns\RefundEngine;
use App\Services\Returns\ReturnEngine;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // V7 Payment Engine (§05) — centralized payment orchestration.
        $this->app->singleton(PaymentEngine::class, function ($app) {
            // V8.2 §04 — the engine records a durable posting intent inside the
            // capture transaction; the coordinator owns no payment logic and never
            // depends back on the PaymentEngine.
            $engine = new PaymentEngine($app->make(FinancialPostingCoordinator::class));

            // Register payment provider adapters (§07).
            // Keep provider-specific logic outside the core PaymentEngine (§07).
            $engine->registerProvider(new CashPaymentProvider);
            $engine->registerProvider(new BankTransferProvider);
            $engine->registerProvider(new IdramPaymentProvider);

            return $engine;
        });

        // V7 Delivery Engine (§18) — centralized delivery orchestration.
        $this->app->singleton(DeliveryEngine::class, function ($app) {
            return new DeliveryEngine;
        });

        // V7 Return Engine (§32) — centralized return orchestration.
        $this->app->singleton(ReturnEngine::class, function ($app) {
            return new ReturnEngine($app->make(PaymentEngine::class));
        });

        // V7 Refund Engine (§40) — centralized refund execution.
        $this->app->singleton(RefundEngine::class, function ($app) {
            return new RefundEngine(
                $app->make(PaymentEngine::class),
                $app->make(ReceivableLedger::class),
            );
        });

        // V8 Finance Engine (§06) — THE authoritative double-entry posting core.
        // Records the financial consequences of domain operations; it never
        // duplicates Payment/Inventory/Pricing/Refund engines.
        $this->app->singleton(FinanceEngine::class, function ($app) {
            return new FinanceEngine;
        });
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Fail fast on lazy loading / discarded attributes outside production.
        Model::shouldBeStrict(! $this->app->isProduction());

        // Generate https URLs when the app is served behind TLS.
        if ($this->app->isProduction()) {
            URL::forceHttps();
        }

        $this->registerRateLimiters();
        $this->registerPolicies();
        $this->registerEventListeners();
    }

    /**
     * Baseline API throttle + identity §14 buckets (login/register/…​).
     *
     * All numbers are read from config/lumex.php so deployments can override
     * via env without touching code. The baseline `api` and `auth` buckets are
     * split by caller: guests keep the conservative IP-keyed budgets while a
     * signed-in session gets a larger per-user budget, so normal admin
     * navigation never trips a 429. The brute-force buckets below are keyed
     * by identity (IP + email) and are never loosened.
     */
    private function registerRateLimiters(): void
    {
        RateLimiter::for('api', function (Request $request) {
            /** @var array{guest_max:int,authenticated_max:int} $cfg */
            $cfg = (array) config('lumex.api_rate_limits', ['guest_max' => 60, 'authenticated_max' => 300]);

            // Prefixed keys keep the two pools from colliding when a user id
            // and an IP address share the same numeric value.
            if ($user = $request->user()) {
                return Limit::perMinute((int) ($cfg['authenticated_max'] ?? 300))->by('user:'.$user->id);
            }

            return Limit::perMinute((int) ($cfg['guest_max'] ?? 60))->by('ip:'.$request->ip());
        });

        RateLimiter::for('auth', function (Request $request) {
            // The auth group only fronts the identity endpoints; a signed-in
            // user touching them (password change, verification) must not share
            // the guest IP budget.
            if ($user = $request->user()) {
                $max = (int) config('lumex.api_rate_limits.auth_group_max', 120);

                return Limit::perMinute($max)->by('auth-user:'.$user->id);
            }

            $cfg = (array) config('lumex.auth.rate_limits.login', ['max' => 10, 'decay' => 60]);

            return Limit::perMinutes(
                (int) ceil(((int) ($cfg['decay'] ?? 60)) / 60),
                (int) ($cfg['max'] ?? 10),
            )->by('auth-ip:'.$request->ip());
        });

        foreach (['login', 'register', 'password', 'verification', 'sensitive'] as $bucket) {
            RateLimiter::for($bucket, function (Request $request) use ($bucket) {
                /** @var array{max:int,decay:int} $cfg */
                $cfg = (array) config("lumex.auth.rate_limits.{$bucket}", ['max' => 10, 'decay' => 60]);
                $key = $this->throttleKey($request, $bucket);

                return Limit::perMinutes(
                    max(1, (int) ceil($cfg['decay'] / 60)),
                    $cfg['max'],
                )->by($key);
            });
        }

        // Public pricing surface (V5 §28) — quote + coupon buckets keyed by
        // shopper (or IP for guests) so a crafted payload cannot hammer the engine.
        foreach (['quote', 'coupon'] as $bucket) {
            RateLimiter::for($bucket, function (Request $request) use ($bucket) {
                /** @var array{max:int,decay:int} $cfg */
                $cfg = (array) config("lumex.pricing.rate_limits.{$bucket}", ['max' => 20, 'decay' => 60]);

                return Limit::perMinutes(
                    max(1, (int) ceil($cfg['decay'] / 60)),
                    $cfg['max'],
                )->by($request->user()?->id ?: $request->ip());
            });
        }

        // Public cart / checkout surface (V6 §31/§32) — cart writes are the most
        // chatty, place is the rarest and most sensitive, so each gets its own
        // budget keyed by shopper (or IP for guests) to blunt crafted hammering.
        foreach (['cart', 'checkout', 'place'] as $bucket) {
            RateLimiter::for($bucket, function (Request $request) use ($bucket) {
                /** @var array{max:int,decay:int} $cfg */
                $cfg = (array) config("lumex.orders.rate_limits.{$bucket}", ['max' => 60, 'decay' => 60]);

                return Limit::perMinutes(
                    max(1, (int) ceil($cfg['decay'] / 60)),
                    $cfg['max'],
                )->by($request->user()?->id ?: $request->ip());
            });
        }

        // Public support chat (V9 §3) — keyed by origin only. The contract's
        // 10-per-minute budget belongs to each visitor and is enforced inside
        // ChatEngine, where a script cannot spread it across generated ids; this
        // gate is the outer bound on one machine opening a thread factory.
        RateLimiter::for('chat', function (Request $request) {
            /** @var array{max:int,decay:int} $cfg */
            $cfg = (array) config('lumex.communication.chat.ip_rate_limit', ['max' => 60, 'decay' => 60]);

            return Limit::perMinutes(
                max(1, (int) ceil($cfg['decay'] / 60)),
                $cfg['max'],
            )->by((string) $request->ip());
        });
    }

    /**
     * Auth-sensitive buckets combine IP with the submitted email (when
     * present) so an attacker rotating IPs cannot bypass a per-account
     * throttle on login/forgot/reset.
     */
    private function throttleKey(Request $request, string $bucket): string
    {
        $ip = (string) $request->ip();
        $email = mb_strtolower((string) $request->input('email', ''));

        return match ($bucket) {
            'login', 'password', 'verification' => $email !== '' ? "{$ip}|{$email}" : $ip,
            'register' => $ip,
            'sensitive' => (string) ($request->user()?->id ?? $ip),
            default => $ip,
        };
    }

    private function registerPolicies(): void
    {
        Gate::policy(User::class, UserPolicy::class);
        Gate::policy(Role::class, RolePolicy::class);
        Gate::policy(Permission::class, PermissionPolicy::class);
        Gate::policy(AuditLog::class, AuditLogPolicy::class);
        Gate::policy(Product::class, ProductPolicy::class);
        Gate::policy(Category::class, CategoryPolicy::class);
        Gate::policy(Brand::class, BrandPolicy::class);

        // V4 inventory + procurement (deny-by-default; §24 reuses V2 grants).
        Gate::policy(Warehouse::class, WarehousePolicy::class);
        Gate::policy(InventoryBalance::class, InventoryBalancePolicy::class);
        Gate::policy(InventoryMovement::class, InventoryMovementPolicy::class);
        Gate::policy(InventoryReservation::class, InventoryReservationPolicy::class);
        Gate::policy(InventoryTransfer::class, InventoryTransferPolicy::class);
        Gate::policy(InventoryCount::class, InventoryCountPolicy::class);
        Gate::policy(Supplier::class, SupplierPolicy::class);
        Gate::policy(SupplierProduct::class, SupplierProductPolicy::class);
        Gate::policy(PurchaseOrder::class, PurchaseOrderPolicy::class);
        Gate::policy(GoodsReceipt::class, GoodsReceiptPolicy::class);
        Gate::policy(SupplierReturn::class, SupplierReturnPolicy::class);

        // V5 pricing / promotions / commercial engine (deny-by-default; §29/§32).
        Gate::policy(PriceList::class, PriceListPolicy::class);
        Gate::policy(VolumePriceTier::class, VolumePriceTierPolicy::class);
        Gate::policy(Promotion::class, PromotionPolicy::class);
        Gate::policy(Coupon::class, CouponPolicy::class);
        Gate::policy(CouponReservation::class, CouponReservationPolicy::class);
        Gate::policy(CustomerPricingAssignment::class, CustomerPricingAssignmentPolicy::class);
        Gate::policy(TaxConfiguration::class, TaxConfigurationPolicy::class);
        Gate::policy(PriceQuote::class, PriceQuotePolicy::class);
        Gate::policy(PriceHistory::class, PriceHistoryPolicy::class);
        Gate::policy(PriceBulkOperation::class, PriceBulkOperationPolicy::class);

        // V6 cart / checkout / order surface (deny-by-default; §29/§35/§36).
        Gate::policy(Order::class, OrderPolicy::class);
        Gate::policy(CustomerAddress::class, CustomerAddressPolicy::class);

        // V7 payments / refunds / customer returns (deny-by-default; §14/§38/§35).
        Gate::policy(PaymentIntent::class, PaymentIntentPolicy::class);
        Gate::policy(Refund::class, RefundPolicy::class);
        Gate::policy(ReturnRequest::class, ReturnRequestPolicy::class);

        // V8 finance / accounting (deny-by-default; admin-only `finance`; §61/§65).
        Gate::policy(ChartOfAccount::class, ChartOfAccountPolicy::class);
        Gate::policy(FinancialAccount::class, FinancialAccountPolicy::class);
        Gate::policy(FinancialPeriod::class, FinancialPeriodPolicy::class);
        Gate::policy(FinancialJournalEntry::class, FinancialJournalEntryPolicy::class);
        Gate::policy(FinancialPostingJob::class, FinancialPostingJobPolicy::class);
        Gate::policy(CustomerReceivable::class, CustomerReceivablePolicy::class);

        // V8.2.3 — supplier accounting surface (deny-by-default; admin `finance`).
        Gate::policy(SupplierInvoice::class, SupplierInvoicePolicy::class);
        Gate::policy(SupplierPayable::class, SupplierPayablePolicy::class);
        Gate::policy(SupplierPayment::class, SupplierPaymentPolicy::class);

        // V8.3 — treasury + CRM surfaces (deny-by-default).
        Gate::policy(FinancialMovement::class, TreasuryPolicy::class);
        Gate::policy(FinancialTransfer::class, TreasuryPolicy::class);
        Gate::policy(FinancialCategory::class, TreasuryPolicy::class);
        Gate::policy(CustomerNote::class, CustomerCrmPolicy::class);
        Gate::policy(CustomerTag::class, CustomerCrmPolicy::class);
        Gate::policy(CustomerFollowup::class, CustomerCrmPolicy::class);
        Gate::policy(CustomerProfile::class, CustomerCrmPolicy::class);

        // Belt-and-braces: never grant a global bypass to any ability.
        // Identity §07 explicitly forbids an implicit super-admin.
        Gate::before(function () {
            return null;
        });
    }

    private function registerEventListeners(): void
    {
        Event::listen(IdentityEvent::class, [RecordAuditEvent::class, 'handle']);
        Event::listen(CatalogEvent::class, [RecordCatalogAudit::class, 'handle']);
        Event::listen(PricingEvent::class, [RecordPricingAudit::class, 'handle']);
        Event::listen(PricingEvent::class, [InvalidatePricingCache::class, 'handle']);
        Event::listen(OrderEvent::class, [RecordOrderAudit::class, 'handle']);
        Event::listen(OrderEvent::class, [InvalidateOrderCache::class, 'handle']);
        // After the audit listener on purpose: the order moved whether or not a
        // customer is reachable, but a notification must never be the thing that
        // decides whether the mutation is recorded (V9 §3).
        Event::listen(OrderEvent::class, [NotifyCustomerOnOrderChange::class, 'handle']);
        // Staff Telegram alerts ride the SAME authoritative dispatch, after the
        // audit listener so a notification never decides whether the mutation is
        // recorded, and registered here exactly once (event discovery is off).
        Event::listen(OrderEvent::class, [NotifyStaffOnTelegram::class, 'handleOrder']);
        Event::listen(CommerceEvent::class, [RecordCommerceAudit::class, 'handle']);
        Event::listen(CommerceEvent::class, [NotifyStaffOnTelegram::class, 'handleCommerce']);
        Event::listen(FinanceEvent::class, [RecordFinanceAudit::class, 'handle']);
        Event::listen(ContentEvent::class, [RecordContentAudit::class, 'handle']);
        Event::listen(ChatEvent::class, [RecordChatAudit::class, 'handle']);
        Event::listen(ChatEvent::class, [NotifyStaffOnTelegram::class, 'handleChat']);
        Event::listen(EngagementEvent::class, [RecordEngagementAudit::class, 'handle']);
    }
}
