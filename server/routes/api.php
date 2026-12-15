<?php

use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\Admin\AdminAttributeController;
use App\Http\Controllers\Api\V1\Admin\AdminBrandController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogExportController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogImportController;
use App\Http\Controllers\Api\V1\Admin\AdminCategoryController;
use App\Http\Controllers\Api\V1\Admin\AdminProductController;
use App\Http\Controllers\Api\V1\Admin\AdminProductMediaController;
use App\Http\Controllers\Api\V1\Admin\AdminProductRelationController;
use App\Http\Controllers\Api\V1\Admin\AdminProductVariantController;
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
});
