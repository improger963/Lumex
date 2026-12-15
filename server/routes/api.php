<?php

use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\Admin\AuditLogController;
use App\Http\Controllers\Api\V1\Admin\PermissionController;
use App\Http\Controllers\Api\V1\Admin\RoleController;
use App\Http\Controllers\Api\V1\Admin\UserController;
use App\Http\Controllers\Api\V1\AuthController;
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
});
