<?php

use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\Admin\AdminAttributeController;
use App\Http\Controllers\Api\V1\Admin\AdminBrandController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogExportController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogImportController;
use App\Http\Controllers\Api\V1\Admin\AdminCategoryController;
use App\Http\Controllers\Api\V1\Admin\AdminCountController;
use App\Http\Controllers\Api\V1\Admin\AdminGoodsReceiptController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryImportController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryMovementController;
use App\Http\Controllers\Api\V1\Admin\AdminProductController;
use App\Http\Controllers\Api\V1\Admin\AdminProductMediaController;
use App\Http\Controllers\Api\V1\Admin\AdminProductRelationController;
use App\Http\Controllers\Api\V1\Admin\AdminProductVariantController;
use App\Http\Controllers\Api\V1\Admin\AdminPurchaseOrderController;
use App\Http\Controllers\Api\V1\Admin\AdminReservationController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierProductController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierReturnController;
use App\Http\Controllers\Api\V1\Admin\AdminTransferController;
use App\Http\Controllers\Api\V1\Admin\AdminWarehouseController;
use App\Http\Controllers\Api\V1\Admin\AuditLogController;
use App\Http\Controllers\Api\V1\Admin\PermissionController;
use App\Http\Controllers\Api\V1\Admin\RoleController;
use App\Http\Controllers\Api\V1\Admin\UserController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CatalogController;
use App\Http\Controllers\Api\V1\EmailVerificationController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\PasswordController;
use App\Http\Controllers\Api\V1\SessionController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API V1 routes (prefix: /api/v1)
|--------------------------------------------------------------------------
|
| Foundation endpoints (health, openapi) stay open. Identity endpoints were
| added in Backend V2 following docs/backend/ARCHITECTURE.md and
| docs/backend/IDENTITY_AND_SECURITY.md.
|
| Middleware contracts:
|   auth:sanctum            — resolves the stateful cookie session user
|   active                  — EnsureAccountActive (blocked / expired refusal)
|   can.permission:{name}   — PermissionMiddleware (RBAC capability gate)
|   throttle:{bucket}       — RateLimiter registered in AppServiceProvider
|   csrf.double             — double-submit CSRF (see bootstrap/app.php)
|
| Public routes never run auth:sanctum. All authenticated routes also run
| `active` so a suspended or absolutely-expired session is refused before
| any Action touches business state.
|
*/

Route::prefix('health')->group(function (): void {
    Route::get('live', [HealthController::class, 'live']);
    Route::get('ready', [HealthController::class, 'ready']);
});

// OpenAPI document for the implemented endpoints. Never served in production.
Route::get('openapi.yaml', function () {
    abort_if(app()->isProduction(), 404);

    return response()->file(base_path('docs/openapi.yaml'), [
        'Content-Type' => 'application/yaml',
    ]);
});

/* -------------------------------------------------------------------------
 |  Authentication (public)
 | ---------------------------------------------------------------------- */
Route::prefix('auth')->middleware('throttle:auth')->group(function (): void {
    Route::post('register', [AuthController::class, 'register'])
        ->middleware('throttle:register');
    Route::post('login', [AuthController::class, 'login'])
        ->middleware('throttle:login');

    // Password recovery — public, enumeration-safe.
    Route::post('password/forgot', [PasswordController::class, 'forgot'])
        ->middleware('throttle:password');
    Route::post('password/reset', [PasswordController::class, 'reset'])
        ->middleware('throttle:password');

    // Email verification — public token consumption (SPA flow).
    Route::post('email/verify', [EmailVerificationController::class, 'verify'])
        ->middleware('throttle:verification');
    Route::post('email/resend', [EmailVerificationController::class, 'resend'])
        ->middleware('throttle:verification');

    // Laravel signed URL fallback (email link): /auth/email/verify/{id}/{hash}.
    Route::get('email/verify/{id}/{hash}', [EmailVerificationController::class, 'verifySigned'])
        ->middleware(['signed', 'throttle:verification'])
        ->name('auth.email.verify.signed');

    /* ---------------------------------------------------------------------
     |  Authenticated (any active account)
     | ------------------------------------------------------------------ */
    Route::middleware(['auth:sanctum', 'active'])->group(function (): void {
        Route::get('me', [AuthController::class, 'me']);
        Route::post('logout', [AuthController::class, 'logout']);
        Route::post('logout-all', [AuthController::class, 'logoutAll']);

        Route::get('email/verify', [EmailVerificationController::class, 'status']);

        Route::post('password/change', [PasswordController::class, 'change'])
            ->middleware('throttle:sensitive');

        Route::get('sessions', [SessionController::class, 'index']);
        Route::delete('sessions', [SessionController::class, 'destroyAll']);
        Route::delete('sessions/{id}', [SessionController::class, 'destroy'])
            ->where('id', '[A-Za-z0-9_-]+');
    });
});

/* -------------------------------------------------------------------------
 |  Customer account self-service
 | ---------------------------------------------------------------------- */
Route::prefix('account')->middleware(['auth:sanctum', 'active'])->group(function (): void {
    Route::get('profile', [AccountController::class, 'show']);
    Route::patch('profile', [AccountController::class, 'update']);
});

/* -------------------------------------------------------------------------
 |  Public catalog (V3 §14) — published projections only, never auth-gated.
 |  Cost/supplier fields are structurally absent (ProductResource admin=false);
 |  no stock is fabricated (§23). Read results are Redis-cached (§24).
 | ---------------------------------------------------------------------- */
Route::prefix('catalog')->group(function (): void {
    Route::get('products', [CatalogController::class, 'indexProduct']);
    Route::get('products/{identifier}/related', [CatalogController::class, 'related'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::get('products/{identifier}', [CatalogController::class, 'showProduct'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::get('categories', [CatalogController::class, 'indexCategory']);
    Route::get('categories/{identifier}', [CatalogController::class, 'showCategory'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::get('brands', [CatalogController::class, 'indexBrand']);
    Route::get('brands/{identifier}', [CatalogController::class, 'showBrand'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::get('search', [CatalogController::class, 'search']);
    Route::get('filters', [CatalogController::class, 'filters']);
});

/* -------------------------------------------------------------------------
 |  Admin surface — capability-gated per route
 | ---------------------------------------------------------------------- */
Route::prefix('admin')->middleware(['auth:sanctum', 'active'])->group(function (): void {
    // Users
    Route::get('users', [UserController::class, 'index'])
        ->middleware('can.permission:users');
    Route::post('users', [UserController::class, 'store'])
        ->middleware('can.permission:users');
    Route::get('users/{id}', [UserController::class, 'show'])
        ->whereNumber('id')
        ->middleware('can.permission:users');
    Route::patch('users/{id}', [UserController::class, 'update'])
        ->whereNumber('id')
        ->middleware('can.permission:users');
    Route::post('users/{id}/revoke-sessions', [UserController::class, 'revokeSessions'])
        ->whereNumber('id')
        ->middleware('can.permission:users');

    // Roles
    Route::get('roles', [RoleController::class, 'index'])
        ->middleware('can.permission:roles');
    Route::post('roles', [RoleController::class, 'store'])
        ->middleware('can.permission:roles');
    Route::get('roles/{id}', [RoleController::class, 'show'])
        ->whereNumber('id')
        ->middleware('can.permission:roles');
    Route::patch('roles/{id}', [RoleController::class, 'update'])
        ->whereNumber('id')
        ->middleware('can.permission:roles');
    Route::delete('roles/{id}', [RoleController::class, 'delete'])
        ->whereNumber('id')
        ->middleware('can.permission:roles');

    // Permissions catalog (read-only)
    Route::get('permissions', [PermissionController::class, 'index'])
        ->middleware('can.permission:roles');

    // Audit trail
    Route::get('audit-logs', [AuditLogController::class, 'index'])
        ->middleware('can.permission:audit');

    /* -----------------------------------------------------------------
     |  Catalog management (V3 §15) — every mutation is capability-gated
     |  and audited inside its Action. Products/attributes/imports/exports
     |  share the `products` grant; categories and brands have their own.
     | -------------------------------------------------------------- */
    Route::prefix('catalog')->group(function (): void {
        // Products + lifecycle + bulk (§07 / §08)
        Route::middleware('can.permission:products')->group(function (): void {
            Route::get('products', [AdminProductController::class, 'index']);
            Route::post('products/bulk', [AdminProductController::class, 'bulk']);
            Route::post('products', [AdminProductController::class, 'store']);
            Route::get('products/{product}', [AdminProductController::class, 'show'])->whereNumber('product');
            Route::patch('products/{product}', [AdminProductController::class, 'update'])->whereNumber('product');
            Route::post('products/{product}/status', [AdminProductController::class, 'status'])->whereNumber('product');

            // Variants (§11)
            Route::get('products/{product}/variants', [AdminProductVariantController::class, 'index'])->whereNumber('product');
            Route::post('products/{product}/variants', [AdminProductVariantController::class, 'store'])->whereNumber('product');
            Route::patch('products/{product}/variants/{variant}', [AdminProductVariantController::class, 'update'])->whereNumber(['product', 'variant']);
            Route::delete('products/{product}/variants/{variant}', [AdminProductVariantController::class, 'destroy'])->whereNumber(['product', 'variant']);

            // Media (§12)
            Route::get('products/{product}/images', [AdminProductMediaController::class, 'index'])->whereNumber('product');
            Route::post('products/{product}/images', [AdminProductMediaController::class, 'store'])->whereNumber('product');
            Route::delete('products/{product}/images/{image}', [AdminProductMediaController::class, 'destroy'])->whereNumber(['product', 'image']);

            // Relationships (§13)
            Route::get('products/{product}/relations', [AdminProductRelationController::class, 'index'])->whereNumber('product');
            Route::post('products/{product}/relations', [AdminProductRelationController::class, 'store'])->whereNumber('product');
            Route::delete('relations/{relation}', [AdminProductRelationController::class, 'destroy'])->whereNumber('relation');

            // Dynamic attributes + options (§09 / §10)
            Route::get('attributes', [AdminAttributeController::class, 'index']);
            Route::post('attributes', [AdminAttributeController::class, 'store']);
            Route::get('attributes/{attribute}', [AdminAttributeController::class, 'show'])->whereNumber('attribute');
            Route::patch('attributes/{attribute}', [AdminAttributeController::class, 'update'])->whereNumber('attribute');
            Route::delete('attributes/{attribute}', [AdminAttributeController::class, 'destroy'])->whereNumber('attribute');
            Route::get('attributes/{attribute}/options', [AdminAttributeController::class, 'indexOptions'])->whereNumber('attribute');
            Route::post('attributes/{attribute}/options', [AdminAttributeController::class, 'storeOption'])->whereNumber('attribute');
            Route::patch('attributes/{attribute}/options/{option}', [AdminAttributeController::class, 'updateOption'])->whereNumber(['attribute', 'option']);
            Route::delete('attributes/{attribute}/options/{option}', [AdminAttributeController::class, 'destroyOption'])->whereNumber(['attribute', 'option']);

            // Import (§19) / export (§20)
            Route::post('imports', [AdminCatalogImportController::class, 'store']);
            Route::get('imports', [AdminCatalogImportController::class, 'index']);
            Route::get('imports/{import}', [AdminCatalogImportController::class, 'show'])->whereNumber('import');
            Route::get('exports', AdminCatalogExportController::class);
        });

        // Categories (§05)
        Route::middleware('can.permission:categories')->group(function (): void {
            Route::get('categories', [AdminCategoryController::class, 'index']);
            Route::put('categories/reorder', [AdminCategoryController::class, 'reorder']);
            Route::post('categories', [AdminCategoryController::class, 'store']);
            Route::get('categories/{category}', [AdminCategoryController::class, 'show'])->whereNumber('category');
            Route::patch('categories/{category}', [AdminCategoryController::class, 'update'])->whereNumber('category');
            Route::put('categories/{category}/attributes', [AdminCategoryController::class, 'syncAttributes'])->whereNumber('category');
            Route::delete('categories/{category}', [AdminCategoryController::class, 'destroy'])->whereNumber('category');
        });

        // Brands (§06)
        Route::middleware('can.permission:brands')->group(function (): void {
            Route::get('brands', [AdminBrandController::class, 'index']);
            Route::post('brands', [AdminBrandController::class, 'store']);
            Route::get('brands/{brand}', [AdminBrandController::class, 'show'])->whereNumber('brand');
            Route::patch('brands/{brand}', [AdminBrandController::class, 'update'])->whereNumber('brand');
            Route::delete('brands/{brand}', [AdminBrandController::class, 'destroy'])->whereNumber('brand');
        });
    });

    /* -----------------------------------------------------------------
     |  Warehouses (V4 §12 / §22) — inventory capability, full CRUD minus
     |  hard-delete-with-history (DELETE deactivates when referenced).
     | -------------------------------------------------------------- */
    Route::prefix('warehouses')->middleware('can.permission:inventory')->group(function (): void {
        Route::get('', [AdminWarehouseController::class, 'index']);
        Route::post('', [AdminWarehouseController::class, 'store']);
        Route::get('{warehouse}', [AdminWarehouseController::class, 'show'])->whereNumber('warehouse');
        Route::patch('{warehouse}', [AdminWarehouseController::class, 'update'])->whereNumber('warehouse');
        Route::delete('{warehouse}', [AdminWarehouseController::class, 'destroy'])->whereNumber('warehouse');
    });

    /* -----------------------------------------------------------------
     |  Inventory (V4 §22). Reads + adjustments + reservations run under
     |  `inventory`. Static segments are registered BEFORE the {identifier}
     |  catch-all so document collections are never shadowed.
     | -------------------------------------------------------------- */
    Route::prefix('inventory')->middleware('can.permission:inventory')->group(function (): void {
        Route::get('', [AdminInventoryController::class, 'index']);
        Route::get('low-stock', [AdminInventoryController::class, 'lowStock']);
        Route::get('planning', [AdminInventoryController::class, 'planning']);
        Route::post('adjustments', [AdminInventoryController::class, 'adjust']);

        Route::get('movements', [AdminInventoryMovementController::class, 'index']);

        Route::get('reservations', [AdminReservationController::class, 'index']);
        Route::post('reservations', [AdminReservationController::class, 'store']);
        Route::post('reservations/{reservation}/settle', [AdminReservationController::class, 'settle'])
            ->whereNumber('reservation');

        // Transfers (§12) — one endpoint per lifecycle verb.
        Route::prefix('transfers')->group(function (): void {
            Route::get('', [AdminTransferController::class, 'index']);
            Route::post('', [AdminTransferController::class, 'store']);
            Route::get('{transfer}', [AdminTransferController::class, 'show'])->whereNumber('transfer');
            Route::post('{transfer}/approve', [AdminTransferController::class, 'approve'])->whereNumber('transfer');
            Route::post('{transfer}/dispatch', [AdminTransferController::class, 'dispatch'])->whereNumber('transfer');
            Route::post('{transfer}/receive', [AdminTransferController::class, 'receive'])->whereNumber('transfer');
            Route::post('{transfer}/cancel', [AdminTransferController::class, 'cancel'])->whereNumber('transfer');
        });

        // Counts (§13).
        Route::prefix('counts')->group(function (): void {
            Route::get('', [AdminCountController::class, 'index']);
            Route::post('', [AdminCountController::class, 'store']);
            Route::get('{count}', [AdminCountController::class, 'show'])->whereNumber('count');
            Route::post('{count}/lines', [AdminCountController::class, 'lines'])->whereNumber('count');
            Route::post('{count}/submit', [AdminCountController::class, 'submit'])->whereNumber('count');
            Route::post('{count}/approve', [AdminCountController::class, 'approve'])->whereNumber('count');
            Route::post('{count}/cancel', [AdminCountController::class, 'cancel'])->whereNumber('count');
        });

        // Inventory opening-balance imports (§27) — engine-only posting.
        Route::prefix('imports')->group(function (): void {
            Route::get('', [AdminInventoryImportController::class, 'index']);
            Route::post('', [AdminInventoryImportController::class, 'store']);
            Route::get('{import}', [AdminInventoryImportController::class, 'show'])->whereNumber('import');
        });

        // Per-sellable picture LAST: accepts variant:/product: prefixes or a SKU.
        Route::get('{identifier}', [AdminInventoryController::class, 'show'])
            ->where('identifier', '[A-Za-z0-9._\-:]+');
    });

    /* -----------------------------------------------------------------
     |  Suppliers + procurement (V4 §23). Buyers work under `purchases`;
     |  approval, receipt cancellation, and closing need `purchases.manage`
     |  (enforced per-route AND per-model through the policies). Supplier
     |  master data uses `suppliers`; returns use the V2 `returns` grant.
     | -------------------------------------------------------------- */
    Route::middleware('can.permission:suppliers')->group(function (): void {
        Route::get('suppliers', [AdminSupplierController::class, 'index']);
        Route::post('suppliers', [AdminSupplierController::class, 'store']);
        Route::get('suppliers/{supplier}', [AdminSupplierController::class, 'show'])->whereNumber('supplier');
        Route::patch('suppliers/{supplier}', [AdminSupplierController::class, 'update'])->whereNumber('supplier');
        Route::delete('suppliers/{supplier}', [AdminSupplierController::class, 'destroy'])->whereNumber('supplier');

        Route::get('supplier-products', [AdminSupplierProductController::class, 'index']);
        Route::post('supplier-products', [AdminSupplierProductController::class, 'store']);
        Route::patch('supplier-products/{supplierProduct}', [AdminSupplierProductController::class, 'update'])->whereNumber('supplierProduct');
        Route::delete('supplier-products/{supplierProduct}', [AdminSupplierProductController::class, 'destroy'])->whereNumber('supplierProduct');
    });

    Route::prefix('purchase-orders')->middleware('can.permission:purchases')->group(function (): void {
        Route::get('', [AdminPurchaseOrderController::class, 'index']);
        Route::post('', [AdminPurchaseOrderController::class, 'store']);
        Route::get('{purchaseOrder}', [AdminPurchaseOrderController::class, 'show'])->whereNumber('purchaseOrder');
        Route::patch('{purchaseOrder}', [AdminPurchaseOrderController::class, 'update'])->whereNumber('purchaseOrder');
        Route::post('{purchaseOrder}/submit', [AdminPurchaseOrderController::class, 'submit'])->whereNumber('purchaseOrder');
        Route::post('{purchaseOrder}/order', [AdminPurchaseOrderController::class, 'order'])->whereNumber('purchaseOrder');
        Route::post('{purchaseOrder}/cancel', [AdminPurchaseOrderController::class, 'cancel'])->whereNumber('purchaseOrder');
        Route::post('{purchaseOrder}/receipts', [AdminPurchaseOrderController::class, 'receipt'])->whereNumber('purchaseOrder');
        Route::get('{purchaseOrder}/receipts', [AdminPurchaseOrderController::class, 'receipts'])->whereNumber('purchaseOrder');

        // Management-grant transitions (§16 / §24).
        Route::post('{purchaseOrder}/approve', [AdminPurchaseOrderController::class, 'approve'])
            ->whereNumber('purchaseOrder')->middleware('can.permission:purchases.manage');
        Route::post('{purchaseOrder}/close', [AdminPurchaseOrderController::class, 'close'])
            ->whereNumber('purchaseOrder')->middleware('can.permission:purchases.manage');
    });

    Route::prefix('goods-receipts')->middleware('can.permission:purchases')->group(function (): void {
        Route::get('', [AdminGoodsReceiptController::class, 'index']);
        Route::get('{goodsReceipt}', [AdminGoodsReceiptController::class, 'show'])->whereNumber('goodsReceipt');
        Route::post('{goodsReceipt}/cancel', [AdminGoodsReceiptController::class, 'cancel'])
            ->whereNumber('goodsReceipt')->middleware('can.permission:purchases.manage');
    });

    Route::prefix('supplier-returns')->middleware('can.permission:returns')->group(function (): void {
        Route::get('', [AdminSupplierReturnController::class, 'index']);
        Route::post('', [AdminSupplierReturnController::class, 'store']);
        Route::get('{supplierReturn}', [AdminSupplierReturnController::class, 'show'])->whereNumber('supplierReturn');
        Route::post('{supplierReturn}/cancel', [AdminSupplierReturnController::class, 'cancel'])->whereNumber('supplierReturn');
    });
});
