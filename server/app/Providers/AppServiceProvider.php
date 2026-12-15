<?php

namespace App\Providers;

use App\Events\CatalogEvent;
use App\Events\IdentityEvent;
use App\Listeners\RecordAuditEvent;
use App\Listeners\RecordCatalogAudit;
use App\Models\AuditLog;
use App\Models\Brand;
use App\Models\Category;
use App\Models\GoodsReceipt;
use App\Models\InventoryBalance;
use App\Models\InventoryCount;
use App\Models\InventoryMovement;
use App\Models\InventoryReservation;
use App\Models\InventoryTransfer;
use App\Models\Permission;
use App\Models\Product;
use App\Models\PurchaseOrder;
use App\Models\Role;
use App\Models\Supplier;
use App\Models\SupplierProduct;
use App\Models\SupplierReturn;
use App\Models\User;
use App\Models\Warehouse;
use App\Policies\AuditLogPolicy;
use App\Policies\BrandPolicy;
use App\Policies\CategoryPolicy;
use App\Policies\GoodsReceiptPolicy;
use App\Policies\InventoryBalancePolicy;
use App\Policies\InventoryCountPolicy;
use App\Policies\InventoryMovementPolicy;
use App\Policies\InventoryReservationPolicy;
use App\Policies\InventoryTransferPolicy;
use App\Policies\PermissionPolicy;
use App\Policies\ProductPolicy;
use App\Policies\PurchaseOrderPolicy;
use App\Policies\RolePolicy;
use App\Policies\SupplierPolicy;
use App\Policies\SupplierProductPolicy;
use App\Policies\SupplierReturnPolicy;
use App\Policies\UserPolicy;
use App\Policies\WarehousePolicy;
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
        //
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
     * via env without touching code.
     */
    private function registerRateLimiters(): void
    {
        RateLimiter::for('api', function (Request $request) {
            return Limit::perMinute(60)->by($request->user()?->id ?: $request->ip());
        });

        RateLimiter::for('auth', function (Request $request) {
            $cfg = (array) config('lumex.auth.rate_limits.login', ['max' => 10, 'decay' => 60]);

            return Limit::perMinutes(
                (int) ceil(((int) ($cfg['decay'] ?? 60)) / 60),
                (int) ($cfg['max'] ?? 10),
            )->by($request->ip());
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
    }
}
