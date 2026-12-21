<?php

use App\Http\Controllers\Api\V1\AccountAddressController;
use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\AccountNotificationController;
use App\Http\Controllers\Api\V1\AccountOrderController;
use App\Http\Controllers\Api\V1\AccountPaymentController;
use App\Http\Controllers\Api\V1\AccountReturnController;
use App\Http\Controllers\Api\V1\Admin\AdminAttributeController;
use App\Http\Controllers\Api\V1\Admin\AdminBrandController;
use App\Http\Controllers\Api\V1\Admin\AdminBulkPriceController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogExportController;
use App\Http\Controllers\Api\V1\Admin\AdminCatalogImportController;
use App\Http\Controllers\Api\V1\Admin\AdminCategoryController;
use App\Http\Controllers\Api\V1\Admin\AdminChartOfAccountController;
use App\Http\Controllers\Api\V1\Admin\AdminCountController;
use App\Http\Controllers\Api\V1\Admin\AdminCouponController;
use App\Http\Controllers\Api\V1\Admin\AdminCustomerCrmController;
use App\Http\Controllers\Api\V1\Admin\AdminCustomerDirectoryController;
use App\Http\Controllers\Api\V1\Admin\AdminCustomerPricingController;
use App\Http\Controllers\Api\V1\Admin\AdminDailyOfferController;
use App\Http\Controllers\Api\V1\Admin\AdminDeliveryController;
use App\Http\Controllers\Api\V1\Admin\AdminFinancialAccountController;
use App\Http\Controllers\Api\V1\Admin\AdminFinancialPeriodController;
use App\Http\Controllers\Api\V1\Admin\AdminGoodsReceiptController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryImportController;
use App\Http\Controllers\Api\V1\Admin\AdminInventoryMovementController;
use App\Http\Controllers\Api\V1\Admin\AdminJournalController;
use App\Http\Controllers\Api\V1\Admin\AdminManualOrderController;
use App\Http\Controllers\Api\V1\Admin\AdminModerationController;
use App\Http\Controllers\Api\V1\Admin\AdminOrderController;
use App\Http\Controllers\Api\V1\Admin\AdminPaymentController;
use App\Http\Controllers\Api\V1\Admin\AdminPostingJobController;
use App\Http\Controllers\Api\V1\Admin\AdminPriceExportController;
use App\Http\Controllers\Api\V1\Admin\AdminPriceHistoryController;
use App\Http\Controllers\Api\V1\Admin\AdminPriceImportController;
use App\Http\Controllers\Api\V1\Admin\AdminPriceListController;
use App\Http\Controllers\Api\V1\Admin\AdminPricingController;
use App\Http\Controllers\Api\V1\Admin\AdminProductController;
use App\Http\Controllers\Api\V1\Admin\AdminProductDiscountController;
use App\Http\Controllers\Api\V1\Admin\AdminProductMediaController;
use App\Http\Controllers\Api\V1\Admin\AdminProductRelationController;
use App\Http\Controllers\Api\V1\Admin\AdminProductVariantController;
use App\Http\Controllers\Api\V1\Admin\AdminPromotionController;
use App\Http\Controllers\Api\V1\Admin\AdminPurchaseOrderController;
use App\Http\Controllers\Api\V1\Admin\AdminReceivableController;
use App\Http\Controllers\Api\V1\Admin\AdminRefundController;
use App\Http\Controllers\Api\V1\Admin\AdminReportController;
use App\Http\Controllers\Api\V1\Admin\AdminReservationController;
use App\Http\Controllers\Api\V1\Admin\AdminReturnController;
use App\Http\Controllers\Api\V1\Admin\AdminSettingsController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierInvoiceController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierLedgerController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierPayableController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierPaymentController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierProductController;
use App\Http\Controllers\Api\V1\Admin\AdminSupplierReturnController;
use App\Http\Controllers\Api\V1\Admin\AdminTaxController;
use App\Http\Controllers\Api\V1\Admin\AdminTransferController;
use App\Http\Controllers\Api\V1\Admin\AdminTreasuryController;
use App\Http\Controllers\Api\V1\Admin\AdminVolumeTierController;
use App\Http\Controllers\Api\V1\Admin\AdminWarehouseController;
use App\Http\Controllers\Api\V1\Admin\AuditLogController;
use App\Http\Controllers\Api\V1\Admin\ChatController as AdminChatController;
use App\Http\Controllers\Api\V1\Admin\ContentController;
use App\Http\Controllers\Api\V1\Admin\MediaController;
use App\Http\Controllers\Api\V1\Admin\NotificationTemplateController as AdminNotificationTemplateController;
use App\Http\Controllers\Api\V1\Admin\OutboxController as AdminOutboxController;
use App\Http\Controllers\Api\V1\Admin\PermissionController;
use App\Http\Controllers\Api\V1\Admin\RoleController;
use App\Http\Controllers\Api\V1\Admin\TelegramController;
use App\Http\Controllers\Api\V1\Admin\UserController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\BackInStockSubscriptionController;
use App\Http\Controllers\Api\V1\CallbackController;
use App\Http\Controllers\Api\V1\CartController;
use App\Http\Controllers\Api\V1\CatalogController;
use App\Http\Controllers\Api\V1\ChatController;
use App\Http\Controllers\Api\V1\CheckoutController;
use App\Http\Controllers\Api\V1\CheckoutDeliveryController;
use App\Http\Controllers\Api\V1\CouponController;
use App\Http\Controllers\Api\V1\EmailVerificationController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\NewsletterSubscriptionController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\PasswordController;
use App\Http\Controllers\Api\V1\PaymentWebhookController;
use App\Http\Controllers\Api\V1\PricingController;
use App\Http\Controllers\Api\V1\ProductReviewController;
use App\Http\Controllers\Api\V1\SessionController;
use App\Http\Controllers\Api\V1\SiteContentController;
use App\Http\Controllers\Api\V1\StoreSettingsController;
use App\Http\Controllers\Api\V1\TelegramWebhookController;
use App\Http\Controllers\Api\V1\WishlistController;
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
    // The caller's own live commercial tier (wholesale | vip | null), resolved exactly
    // as the pricing engine resolves it. Read-only: it labels a ladder, it never prices one.
    Route::get('pricing-group', [AccountController::class, 'pricingGroup']);

    // Closing an account is the one irreversible-feeling write in the customer space,
    // so it costs a password re-check and gets the tightest public write bucket.
    Route::delete('', [AccountController::class, 'destroy'])
        ->middleware('throttle:sensitive');

    // Address book (V6 §10 / §34) — owner-scoped CRUD.
    Route::get('addresses', [AccountAddressController::class, 'index']);
    Route::post('addresses', [AccountAddressController::class, 'store']);
    Route::get('addresses/{address}', [AccountAddressController::class, 'show'])->whereNumber('address');
    Route::patch('addresses/{address}', [AccountAddressController::class, 'update'])->whereNumber('address');
    Route::post('addresses/{address}/default', [AccountAddressController::class, 'setDefault'])->whereNumber('address');
    Route::delete('addresses/{address}', [AccountAddressController::class, 'destroy'])->whereNumber('address');

    // Order self-service (V6 §29 / §30) — own orders only.
    Route::get('orders', [AccountOrderController::class, 'index']);
    Route::get('orders/{order}', [AccountOrderController::class, 'show'])->where('order', '[A-Za-z0-9_-]+');
    Route::post('orders/{order}/cancel', [AccountOrderController::class, 'cancel'])->where('order', '[A-Za-z0-9_-]+');
    Route::patch('orders/{order}', [AccountOrderController::class, 'amend'])->where('order', '[A-Za-z0-9_-]+');

    // Payments self-service (V7 §08-§12) — eligible methods, intents, private
    // evidence. Confirmation is NEVER customer work (§08/§09).
    Route::get('orders/{order}/payment-methods', [AccountPaymentController::class, 'methods'])->where('order', '[A-Za-z0-9_-]+');
    Route::post('orders/{order}/payments', [AccountPaymentController::class, 'initiate'])->where('order', '[A-Za-z0-9_-]+');
    Route::get('orders/{order}/payments', [AccountPaymentController::class, 'index'])->where('order', '[A-Za-z0-9_-]+');
    Route::post('orders/{order}/payments/evidence', [AccountPaymentController::class, 'uploadEvidenceAction'])->where('order', '[A-Za-z0-9_-]+');

    // Returns self-service (V7 §32-§35) — eligibility, RMA creation, own history.
    Route::get('orders/{order}/return-eligibility', [AccountReturnController::class, 'eligibility'])->where('order', '[A-Za-z0-9_-]+');
    Route::post('orders/{order}/returns', [AccountReturnController::class, 'store'])->where('order', '[A-Za-z0-9_-]+');
    Route::get('returns', [AccountReturnController::class, 'index']);
    Route::get('returns/{return}', [AccountReturnController::class, 'show'])->where('return', '[A-Za-z0-9_-]+');
    Route::post('returns/{return}/cancel', [AccountReturnController::class, 'cancel'])->where('return', '[A-Za-z0-9_-]+');

    /* -----------------------------------------------------------------
     |  Communication self-service (V9 §3) — the account's own opt-ins and
     |  its delivery log. There is no id in either URL on purpose: the
     |  recipient is whoever the session belongs to, so no parameter can
     |  name another customer's data. `email`/`phone` are read from the
     |  account too, which is what stops a request from pointing order
     |  confirmations at an address the caller controls.
     | -------------------------------------------------------------- */
    Route::get('notification-preferences', [AccountNotificationController::class, 'preferences']);
    Route::put('notification-preferences', [AccountNotificationController::class, 'updatePreferences']);
    Route::get('messages', [AccountNotificationController::class, 'messages']);
});

/* -------------------------------------------------------------------------
 |  Public catalog (V3 §14) — published projections only, never auth-gated.
 |  Cost/supplier fields are structurally absent (ProductResource admin=false);
 |  no stock is fabricated (§23). Read results are Redis-cached (§24).
 | ---------------------------------------------------------------------- */
Route::prefix('catalog')->group(function (): void {
    Route::get('products', [CatalogController::class, 'indexProduct']);
    Route::get('best-sellers', [CatalogController::class, 'bestSellers']);
    // Registered before the {identifier} catch-all: "by-ids" is a valid identifier
    // character-wise, so the static segment must win the match (§ route order).
    Route::get('products/by-ids', [CatalogController::class, 'productsByIds']);
    Route::get('products/{identifier}/related', [CatalogController::class, 'related'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::get('products/{identifier}/co-purchased', [CatalogController::class, 'coPurchased'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');

    // Reviews and the waitlist (real-backend parity tranche). The approved-only list is
    // as public as the product page it decorates; both writes are throttled because
    // they accept free text from anybody. They MUST precede products/{identifier},
    // whose pattern also matches a slash.
    Route::get('products/{identifier}/reviews', [ProductReviewController::class, 'index'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+');
    Route::post('products/{identifier}/reviews', [ProductReviewController::class, 'store'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+')
        ->middleware(['auth:sanctum', 'active', 'throttle:sensitive']);
    Route::post('products/{identifier}/back-in-stock', [BackInStockSubscriptionController::class, 'store'])
        ->where('identifier', '[A-Za-z0-9._\-\/]+')
        ->middleware('throttle:sensitive');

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
 |  Public site content (V9 §1) — the whole storefront CMS in one read.
 |  Never auth-gated. Drafts, unpublished pages and private media are
 |  structurally absent from the projection, so a scheduled campaign cannot
 |  leak here; the single cached read is identical for every visitor.
 | ---------------------------------------------------------------------- */
Route::get('site/content', [SiteContentController::class, 'index']);

/* -------------------------------------------------------------------------
 |  Public store settings + engagement writes (real-backend parity tranche).
 |  These are the last storefront surfaces that used to live only in the
 |  browser's IndexedDB. `/settings` is the storefront-safe projection — the
 |  finance block is stripped in StoreSettingsService::publicView(), never
 |  hidden by the client. Every write here accepts contact details or free
 |  text from an anonymous visitor, so each one is throttled as `sensitive`
 |  and none of them is ever trusted beyond its own row.
 | ---------------------------------------------------------------------- */
Route::get('settings', [StoreSettingsController::class, 'show']);
Route::post('callbacks', [CallbackController::class, 'store'])
    ->middleware('throttle:sensitive');
Route::post('newsletter/subscriptions', [NewsletterSubscriptionController::class, 'store'])
    ->middleware('throttle:sensitive');

/* -------------------------------------------------------------------------
 |  Support chat (V9 §3) — public and guest-capable, because writing to
 |  support has never required an account. Ownership is deliberately NOT a
 |  route concern: ChatEngine resolves the thread from the server-issued
 |  binding cookie (or the session, for a signed-in customer) and refuses a
 |  transcript that belongs to somebody else. `throttle:chat` is the coarse
 |  per-origin gate; the contract's 10-messages-per-minute budget is keyed by
 |  visitor inside the engine, where a shared IP cannot consume it for
 |  everyone else.
 | ---------------------------------------------------------------------- */
Route::prefix('chat')->middleware('throttle:chat')->group(function (): void {
    Route::get('conversation', [ChatController::class, 'conversation']);
    Route::post('conversation', [ChatController::class, 'startOrUpdate']);
    Route::post('messages', [ChatController::class, 'message']);
    Route::post('read', [ChatController::class, 'read']);
});

/* -------------------------------------------------------------------------
 |  Notification bell (V9 §3) — public, because a guest who ordered without an
 |  account still has to see its status change, and the widget polls before
 |  anybody signs in. An unknown identity answers `[]` rather than 401.
 |  Ownership is not a route concern: NotificationCenter filters every query by
 |  the caller's session identity (user id, session-verified account email) or
 |  the GuestAccess cookie issued at guest-order placement / support-thread
 |  open (audit F08). Caller-supplied email/visitorId params are never read.
 | ---------------------------------------------------------------------- */
Route::prefix('notifications')->group(function (): void {
    Route::get('', [NotificationController::class, 'index']);
    Route::post('read-all', [NotificationController::class, 'readAll']);
    Route::patch('{notification}/read', [NotificationController::class, 'markRead'])->whereUuid('notification');
});

/* -------------------------------------------------------------------------
 |  Public pricing (V5 §22 / §28) — single price resolution, quotes and the
 |  daily offer. Never auth-gated; identity (tier/assignment) is derived from
 |  the stateful session when one exists, so a guest prices as a guest. All
 |  money is computed server-side and only mirrored by the client (§03).
 | ---------------------------------------------------------------------- */
Route::prefix('pricing')->group(function (): void {
    Route::get('price', [PricingController::class, 'price'])->middleware('throttle:quote');
    Route::get('daily-offer', [PricingController::class, 'dailyOffer']);
    Route::post('quote', [PricingController::class, 'quote'])->middleware('throttle:quote');

    // Re-reading a stored snapshot needs the owning shopper (§24 ownership).
    Route::middleware(['auth:sanctum', 'active'])->group(function (): void {
        Route::get('quotes/{publicId}', [PricingController::class, 'show'])
            ->where('publicId', '[A-Za-z0-9_-]+');
    });
});

// Public coupon surface (V5 §18 / §19): validation is pure, reservation is the
// authenticated checkout-boundary hold (consumption lands in V6).
Route::prefix('coupons')->group(function (): void {
    Route::post('validate', [CouponController::class, 'validate'])->middleware('throttle:coupon');
    Route::post('reserve', [CouponController::class, 'reserve'])
        ->middleware(['auth:sanctum', 'active', 'throttle:coupon']);
});

/* -------------------------------------------------------------------------
 |  Wishlist (V10 §2) — device- or account-scoped favourite lists persisted on
 |  the server. Guest scopes are open (they grant no account access); account
 |  scopes enforce owner-or-support authorization inside the controller.
 | ---------------------------------------------------------------------- */
Route::prefix('wishlist')->group(function (): void {
    Route::get('', [WishlistController::class, 'index']);
    Route::post('', [WishlistController::class, 'toggle']);
    Route::post('merge', [WishlistController::class, 'merge'])
        ->middleware(['auth:sanctum', 'active']);
});

/* -------------------------------------------------------------------------
 |  Cart (V6 §04-§09 / §31) — public for guests (opaque token) and live for an
 |  authenticated shopper. No item ever reserves stock and no total is trusted
 |  from the client: every figure is re-derived by PricingEngine on read.
 | ---------------------------------------------------------------------- */
Route::prefix('cart')->middleware('throttle:cart')->group(function (): void {
    Route::get('', [CartController::class, 'show']);
    Route::post('items', [CartController::class, 'addItem']);
    Route::patch('items/{item}', [CartController::class, 'updateItem'])->whereNumber('item');
    Route::delete('items/{item}', [CartController::class, 'removeItem'])->whereNumber('item');
    Route::put('coupon', [CartController::class, 'coupon']);
    Route::delete('', [CartController::class, 'clear']);

    // Folding a guest cart into the account on login (§07) needs a principal.
    Route::post('merge', [CartController::class, 'merge'])
        ->middleware(['auth:sanctum', 'active']);
});

/* -------------------------------------------------------------------------
 |  Checkout (V6 §11-§17 / §32) — session-scoped, guest-capable. Placement runs
 |  the single atomic, idempotent transaction and is throttled hardest (§16).
 | ---------------------------------------------------------------------- */
Route::prefix('checkout')->middleware('throttle:checkout')->group(function (): void {
    Route::post('', [CheckoutController::class, 'begin']);
    Route::patch('{session}', [CheckoutController::class, 'update'])
        ->where('session', '[A-Za-z0-9_-]+');
    Route::post('{session}/quote', [CheckoutController::class, 'quote'])
        ->where('session', '[A-Za-z0-9_-]+');
    Route::post('{session}/place', [CheckoutController::class, 'place'])
        ->where('session', '[A-Za-z0-9_-]+')->middleware('throttle:place');

    // V7 §24 — authoritative delivery quotation against the session; ownership
    // re-asserted inside the controller (§36), fee never client-submitted (§23).
    Route::post('{session}/delivery-quote', [CheckoutDeliveryController::class, 'quote'])
        ->where('session', '[A-Za-z0-9_-]+');
});

// Guest order tracking — token-scoped public access, never a listing (§30).
Route::get('orders/track/{orderNumber}', [AccountOrderController::class, 'track'])
    ->where('orderNumber', '[A-Za-z0-9_-]+');

/* -------------------------------------------------------------------------
 |  Payment provider webhooks (V7 §15) — machine-to-machine ingress. No
 |  session, no CSRF exemption beyond the narrow callback scope; signature
 |  verification, replay protection and amount validation happen inside the
 |  action, never here (§15).
 | ---------------------------------------------------------------------- */
Route::prefix('webhooks')->group(function (): void {
    Route::post('payments/{provider}', [PaymentWebhookController::class, 'handle'])
        ->where('provider', '[A-Za-z0-9_-]+')
        ->middleware('throttle:60,1');

    // Telegram webhook ingress (Telegram Business Notification Center §4).
    // Shared-secret header verification happens inside the controller; an
    // unverifiable update is refused, and a verified one always answers 200.
    Route::post('telegram', [TelegramWebhookController::class, 'handle'])
        ->middleware('throttle:120,1');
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
    // Static segment first: `users/{id}` is whereNumber, but the aggregate must not
    // depend on a future loosening of that pattern (§ route order).
    Route::get('users/order-stats', [UserController::class, 'orderStats'])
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
     |  Moderation queues (real-backend parity tranche) — one capability,
     |  because it is the same person reading a phone number and approving
     |  a review. Writes stamp WHO/WHEN on the domain row itself, so the
     |  queue's history never depends on the audit log being readable.
     | -------------------------------------------------------------- */
    Route::prefix('moderation')->middleware('can.permission:moderation')->group(function (): void {
        Route::get('reviews', [AdminModerationController::class, 'reviews']);
        Route::patch('reviews/{review}', [AdminModerationController::class, 'moderateReview'])->whereNumber('review');
        Route::get('callbacks', [AdminModerationController::class, 'callbacks']);
        Route::post('callbacks/{callback}/handle', [AdminModerationController::class, 'handleCallback'])->whereNumber('callback');
        Route::get('back-in-stock', [AdminModerationController::class, 'backInStock']);
        Route::post('back-in-stock/{subscription}/notified', [AdminModerationController::class, 'markBackInStockNotified'])->whereNumber('subscription');
        Route::get('newsletter', [AdminModerationController::class, 'newsletter']);
    });

    /* -----------------------------------------------------------------
     |  Store settings document (real-backend parity tranche). The read is
     |  multi-capability (`settings` OR `finance`), which the single-value
     |  `can.permission` alias cannot express, so AdminSettingsController
     |  enforces that union itself. Each write is a single capability and
     |  carries it twice: on the route and in its FormRequest::authorize().
     | -------------------------------------------------------------- */
    Route::get('settings', [AdminSettingsController::class, 'show']);
    Route::put('settings/store', [AdminSettingsController::class, 'updateStore'])
        ->middleware('can.permission:settings');
    Route::put('settings/finance', [AdminSettingsController::class, 'updateFinance'])
        ->middleware('can.permission:finance');

    /* -----------------------------------------------------------------
     |  Orders (V6 §29 / §35) — staff console over the four independent
     |  state dimensions. Reads + lifecycle + amendment sit behind
     |  `orders`; physical issue is the separate `orders.fulfill` grant.
     |  Every verb delegates to the shared Actions (identical rules).
     | -------------------------------------------------------------- */
    Route::prefix('orders')->middleware('can.permission:orders')->group(function (): void {
        Route::get('', [AdminOrderController::class, 'index']);
        Route::get('counters', [AdminOrderController::class, 'counters']);
        // Staff manual-order workspace (§35): the same cart/checkout/PlaceOrder
        // pipeline as the storefront, scoped to a dedicated guest cart. Declared
        // before the `{order}` wildcard so the literal segments win.
        Route::post('manual/quote', [AdminManualOrderController::class, 'quote']);
        Route::post('manual', [AdminManualOrderController::class, 'place']);
        Route::get('{order}', [AdminOrderController::class, 'show'])->where('order', '[A-Za-z0-9_-]+');
        Route::patch('{order}', [AdminOrderController::class, 'amend'])->where('order', '[A-Za-z0-9_-]+');
        Route::post('{order}/status', [AdminOrderController::class, 'status'])->where('order', '[A-Za-z0-9_-]+');
        Route::post('{order}/cancel', [AdminOrderController::class, 'cancel'])->where('order', '[A-Za-z0-9_-]+');
        Route::post('{order}/fulfill', [AdminOrderController::class, 'fulfill'])
            ->where('order', '[A-Za-z0-9_-]+')->middleware('can.permission:orders.fulfill');
    });

    /* -----------------------------------------------------------------
     |  Finance / accounting (V8 §08 / §22 / §34 / §61) — the internal
     |  operational ledger. Every verb is admin-only behind the dedicated
     |  `finance` capability (deny-by-default). Chart + settlement accounts
     |  are configuration; the journal is append-only (post / preview /
     |  reverse — never edit/delete). Periods gate postings (§34).
     | -------------------------------------------------------------- */
    Route::prefix('finance')->middleware('can.permission:finance')->group(function (): void {
        // Chart of accounts (§08)
        Route::get('accounts', [AdminChartOfAccountController::class, 'index']);
        Route::post('accounts', [AdminChartOfAccountController::class, 'store']);
        Route::get('accounts/{account}', [AdminChartOfAccountController::class, 'show'])->whereNumber('account');
        Route::patch('accounts/{account}', [AdminChartOfAccountController::class, 'update'])->whereNumber('account');
        Route::delete('accounts/{account}', [AdminChartOfAccountController::class, 'destroy'])->whereNumber('account');

        // Settlement accounts (§22)
        Route::get('financial-accounts', [AdminFinancialAccountController::class, 'index']);
        Route::post('financial-accounts', [AdminFinancialAccountController::class, 'store']);
        Route::get('financial-accounts/{financialAccount}', [AdminFinancialAccountController::class, 'show'])->whereNumber('financialAccount');
        Route::patch('financial-accounts/{financialAccount}', [AdminFinancialAccountController::class, 'update'])->whereNumber('financialAccount');
        Route::delete('financial-accounts/{financialAccount}', [AdminFinancialAccountController::class, 'destroy'])->whereNumber('financialAccount');

        // Financial periods (§34)
        Route::get('periods', [AdminFinancialPeriodController::class, 'index']);
        Route::post('periods', [AdminFinancialPeriodController::class, 'store']);
        Route::get('periods/{period}', [AdminFinancialPeriodController::class, 'show'])->whereNumber('period');
        Route::post('periods/{period}/close', [AdminFinancialPeriodController::class, 'close'])->whereNumber('period');
        Route::post('periods/{period}/reopen', [AdminFinancialPeriodController::class, 'reopen'])->whereNumber('period');

        // Journal (§09 / §10 / §32)
        Route::get('journal', [AdminJournalController::class, 'index']);
        Route::post('journal', [AdminJournalController::class, 'store']);
        Route::post('journal/preview', [AdminJournalController::class, 'preview']);
        Route::get('journal/{entry}', [AdminJournalController::class, 'show'])->whereNumber('entry');
        Route::post('journal/{entry}/reverse', [AdminJournalController::class, 'reverse'])->whereNumber('entry');

        // Posting outbox visibility (V8.2 §42) — read-only pending/reconcilable intents.
        Route::get('posting-jobs', [AdminPostingJobController::class, 'index']);
        Route::get('posting-jobs/{job}', [AdminPostingJobController::class, 'show'])->whereNumber('job');

        // Customer receivables + advance settlement (V8.2 §05 / §33) — read-only.
        Route::get('receivables', [AdminReceivableController::class, 'index']);
        Route::get('receivables/{receivable}', [AdminReceivableController::class, 'show'])->whereNumber('receivable');

        // V8.2.3 — Supplier invoice lifecycle (§07 / §09 / §10).
        Route::get('supplier-invoices', [AdminSupplierInvoiceController::class, 'index']);
        Route::post('supplier-invoices', [AdminSupplierInvoiceController::class, 'store']);
        Route::get('supplier-invoices/{invoice}', [AdminSupplierInvoiceController::class, 'show'])->whereNumber('invoice');
        Route::post('supplier-invoices/{invoice}/approve', [AdminSupplierInvoiceController::class, 'approve'])->whereNumber('invoice');
        Route::post('supplier-invoices/{invoice}/recognize', [AdminSupplierInvoiceController::class, 'recognize'])->whereNumber('invoice');
        Route::post('supplier-invoices/{invoice}/cancel', [AdminSupplierInvoiceController::class, 'cancel'])->whereNumber('invoice');

        // V8.2.3 — Supplier payables (§11) — read-only.
        Route::get('supplier-payables', [AdminSupplierPayableController::class, 'index']);
        Route::get('supplier-payables/{payable}', [AdminSupplierPayableController::class, 'show'])->whereNumber('payable');

        // V8.2.3 — Supplier payments (§12 / §13).
        Route::get('supplier-payments', [AdminSupplierPaymentController::class, 'index']);
        Route::post('supplier-payments', [AdminSupplierPaymentController::class, 'store']);
        Route::get('supplier-payments/{payment}', [AdminSupplierPaymentController::class, 'show'])->whereNumber('payment');
        Route::post('supplier-payments/{payment}/confirm', [AdminSupplierPaymentController::class, 'confirm'])->whereNumber('payment');

        // V8.2.3 — GRNI balances, supplier statement, advance allocation (§06 / §18 / §14).
        Route::get('supplier-grni', [AdminSupplierLedgerController::class, 'grni']);
        Route::get('supplier-statement/{supplierId}', [AdminSupplierLedgerController::class, 'statement'])->whereNumber('supplierId');
        Route::post('supplier-advances/allocate', [AdminSupplierLedgerController::class, 'allocateAdvance']);

        // V8.3 §2 — Treasury: income / expense movements, internal transfers, categories.
        Route::get('treasury/movements', [AdminTreasuryController::class, 'indexMovements']);
        Route::post('treasury/movements', [AdminTreasuryController::class, 'storeMovement']);
        Route::get('treasury/movements/{movement}', [AdminTreasuryController::class, 'showMovement'])->whereNumber('movement');
        Route::post('treasury/movements/{movement}/void', [AdminTreasuryController::class, 'voidMovement'])->whereNumber('movement');
        Route::get('treasury/transfers', [AdminTreasuryController::class, 'indexTransfers']);
        Route::post('treasury/transfers', [AdminTreasuryController::class, 'storeTransfer']);
        Route::post('treasury/transfers/{transfer}/post', [AdminTreasuryController::class, 'postTransfer'])->whereNumber('transfer');
        Route::post('treasury/transfers/{transfer}/cancel', [AdminTreasuryController::class, 'cancelTransfer'])->whereNumber('transfer');
        Route::get('treasury/categories', [AdminTreasuryController::class, 'indexCategories']);
        Route::post('treasury/categories', [AdminTreasuryController::class, 'storeCategory']);
        Route::get('treasury/balances', [AdminTreasuryController::class, 'balances']);
        Route::patch('treasury/categories/{category}', [AdminTreasuryController::class, 'updateCategory'])->whereNumber('category');

        // V8.3.2 §4 — business reporting over authoritative ledger data only.
        Route::prefix('reports')->group(function (): void {
            Route::get('sales', [AdminReportController::class, 'sales']);
            Route::get('profit', [AdminReportController::class, 'profit']);
            Route::get('finance', [AdminReportController::class, 'finance']);
            Route::get('finance/simulate', [AdminReportController::class, 'financeSimulate']);
            Route::get('cash-flow', [AdminReportController::class, 'cashFlow']);
            Route::get('customer-debts', [AdminReportController::class, 'customerDebts']);
            Route::get('supplier-debts', [AdminReportController::class, 'supplierDebts']);
            Route::get('inventory-value', [AdminReportController::class, 'inventoryValue']);
            Route::get('best-sellers', [AdminReportController::class, 'bestSellers']);
            Route::get('product-profitability', [AdminReportController::class, 'productProfitability']);
            Route::get('customer-stats', [AdminReportController::class, 'customerStats']);
        });
    });

    /* -----------------------------------------------------------------
     |  Catalog management (V3 §15) — every mutation is capability-gated
     |  and audited inside its Action. Products/attributes/imports/exports
     |  share the `products` grant; categories and brands have their own.
     | -------------------------------------------------------------- */
    Route::prefix('catalog')->group(function (): void {
        // Products + lifecycle + bulk (§07 / §08)
        Route::middleware('can.permission:products')->group(function (): void {
            Route::get('products', [AdminProductController::class, 'index']);
            // Which products real documents already reference — the directory's guard
            // against rewriting a SKU or deleting a product with a history.
            Route::get('products/ordered-product-ids', [AdminProductController::class, 'orderedProductIds']);
            // The create form's pre-filled code, allocated from the rows that exist.
            Route::get('products/sku-suggestion', [AdminProductController::class, 'skuSuggestion']);
            Route::get('products/preview/{slug}', [AdminProductController::class, 'preview']);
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
            Route::post('categories/{category}/restore', [AdminCategoryController::class, 'restore'])->whereNumber('category');
            Route::post('categories/{category}/lifecycle', [AdminCategoryController::class, 'lifecycle'])->whereNumber('category');
            Route::post('categories/{category}/purge', [AdminCategoryController::class, 'purge'])->whereNumber('category');
            Route::delete('categories/{category}', [AdminCategoryController::class, 'destroy'])->whereNumber('category');
        });

        // Brands (§06)
        Route::middleware('can.permission:brands')->group(function (): void {
            Route::get('brands', [AdminBrandController::class, 'index']);
            Route::post('brands', [AdminBrandController::class, 'store']);
            Route::get('brands/{brand}', [AdminBrandController::class, 'show'])->whereNumber('brand');
            Route::patch('brands/{brand}', [AdminBrandController::class, 'update'])->whereNumber('brand');
            Route::post('brands/{brand}/restore', [AdminBrandController::class, 'restore'])->whereNumber('brand');
            Route::post('brands/{brand}/lifecycle', [AdminBrandController::class, 'lifecycle'])->whereNumber('brand');
            Route::post('brands/{brand}/purge', [AdminBrandController::class, 'purge'])->whereNumber('brand');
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

    /* -----------------------------------------------------------------
     |  Payments (V7 §08-§17) — staff console over the payment lifecycle.
     |  Method catalogue, intent directory + ledger, and the explicit money
     |  verbs (cash/bank confirmation, failure, reconciliation). All behind
     |  `payments`; policies re-check per model (§14).
     | -------------------------------------------------------------- */
    Route::prefix('payments')->middleware('can.permission:payments')->group(function (): void {
        Route::get('methods', [AdminPaymentController::class, 'methods']);
        Route::post('intents', [AdminPaymentController::class, 'storeIntentAction']);
        Route::get('intents', [AdminPaymentController::class, 'index']);
        Route::get('intents/{intent}', [AdminPaymentController::class, 'show'])->whereNumber('intent');
        Route::post('intents/{intent}/reconcile', [AdminPaymentController::class, 'reconcileAction'])->whereNumber('intent');
        Route::post('intents/{intent}/attempts', [AdminPaymentController::class, 'createAttemptAction'])->whereNumber('intent');
        Route::get('transactions', [AdminPaymentController::class, 'transactions']);
        Route::get('evidence/{evidence}', [AdminPaymentController::class, 'evidence'])->whereNumber('evidence');
        Route::post('attempts/{attempt}/confirm-cash', [AdminPaymentController::class, 'confirmCashAction'])->whereNumber('attempt');
        Route::post('attempts/{attempt}/confirm-bank', [AdminPaymentController::class, 'confirmBankAction'])->whereNumber('attempt');
        Route::post('attempts/{attempt}/fail', [AdminPaymentController::class, 'failAttempt'])->whereNumber('attempt');
    });

    /* -----------------------------------------------------------------
     |  Refunds (V7 §38-§40) — reads accept `payments` OR `returns.refund`
     |  (resolved in the policy); every money verb is pinned to the
     |  admin-only `returns.refund` grant as belt-and-braces (§40).
     | -------------------------------------------------------------- */
    Route::prefix('refunds')->group(function (): void {
        Route::get('', [AdminRefundController::class, 'index']);
        Route::get('{refund}', [AdminRefundController::class, 'show'])->whereNumber('refund');

        Route::middleware('can.permission:returns.refund')->group(function (): void {
            Route::post('', [AdminRefundController::class, 'store']);
            Route::post('{refund}/approve', [AdminRefundController::class, 'approve'])->whereNumber('refund');
            Route::post('{refund}/execute', [AdminRefundController::class, 'executeAction'])->whereNumber('refund');
            Route::post('{refund}/cancel', [AdminRefundController::class, 'cancel'])->whereNumber('refund');
        });
    });

    /* -----------------------------------------------------------------
     |  Customer returns / RMAs (V7 §32-§43) — one endpoint per lifecycle
     |  verb under `returns`; refund money execution stays behind the
     |  separate `returns.refund` gate (refunds prefix above).
     | -------------------------------------------------------------- */
    Route::prefix('returns')->middleware('can.permission:returns')->group(function (): void {
        Route::get('', [AdminReturnController::class, 'index']);
        Route::get('{return}', [AdminReturnController::class, 'show'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/authorize', [AdminReturnController::class, 'authorizeAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/receipt', [AdminReturnController::class, 'receiptAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/inspection', [AdminReturnController::class, 'inspectionAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/dispositions', [AdminReturnController::class, 'dispositionsAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/restock', [AdminReturnController::class, 'restockAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/complete', [AdminReturnController::class, 'completeAction'])->where('return', '[A-Za-z0-9_-]+');
        Route::post('{return}/cancel', [AdminReturnController::class, 'cancel'])->where('return', '[A-Za-z0-9_-]+');
    });

    /* -----------------------------------------------------------------
     |  Delivery (V7 §18-§24) — read-only oversight of methods, zones,
     |  rates and quote history. Configuration data entry is deliberate;
     |  nothing is inferred or fabricated (§19-§22).
     | -------------------------------------------------------------- */
    Route::prefix('delivery')->middleware('can.permission:delivery')->group(function (): void {
        Route::get('methods', [AdminDeliveryController::class, 'methods']);
        Route::get('methods/{method}', [AdminDeliveryController::class, 'show'])->whereNumber('method');
        Route::get('quotes', [AdminDeliveryController::class, 'quotes']);
        // BUG-013 — conflict report across the settings document, the env
        // catalogue and the delivery-engine tables. Read-only: it lists
        // disagreements, it never resolves or overwrites them.
        Route::get('config-conflicts', [AdminDeliveryController::class, 'configConflicts']);
    });

    /* -----------------------------------------------------------------
     |  Pricing engine (V5 §07–§32). Capability is resolved inside each
     |  policy (authorize() in the controller); promotions/daily offers
     |  allow `discounts` OR `content.merchandising`, so they are NOT
     |  pinned to a single can.permission here. Everything else uses its
     |  dedicated admin grant as belt-and-braces alongside the policy.
     | -------------------------------------------------------------- */
    Route::prefix('pricing')->group(function (): void {
        // Preview is multi-capability (priceLists | discounts | customerPricing);
        // the Form Request authorises, the route only requires an active session.
        Route::post('preview', [AdminPricingController::class, 'preview']);

        // Price lists + tiers (priceLists).
        Route::middleware('can.permission:priceLists')->group(function (): void {
            Route::get('price-lists', [AdminPriceListController::class, 'index']);
            Route::post('price-lists', [AdminPriceListController::class, 'store']);
            Route::get('price-lists/{priceList}', [AdminPriceListController::class, 'show'])->whereNumber('priceList');
            Route::patch('price-lists/{priceList}', [AdminPriceListController::class, 'update'])->whereNumber('priceList');
            Route::post('price-lists/{priceList}/retire', [AdminPriceListController::class, 'retire'])->whereNumber('priceList');
            Route::put('price-lists/{priceList}/items', [AdminPriceListController::class, 'items'])->whereNumber('priceList');

            Route::get('volume-tiers', [AdminVolumeTierController::class, 'index']);
            Route::post('volume-tiers', [AdminVolumeTierController::class, 'store']);
            Route::patch('volume-tiers/{tier}', [AdminVolumeTierController::class, 'update'])->whereNumber('tier');
            Route::delete('volume-tiers/{tier}', [AdminVolumeTierController::class, 'destroy'])->whereNumber('tier');
        });

        // Promotions + daily offers — policy-authorised (discounts | merchandising).
        Route::prefix('promotions')->group(function (): void {
            Route::get('', [AdminPromotionController::class, 'index']);
            Route::post('', [AdminPromotionController::class, 'store']);
            Route::get('{promotion}', [AdminPromotionController::class, 'show'])->whereNumber('promotion');
            Route::patch('{promotion}', [AdminPromotionController::class, 'update'])->whereNumber('promotion');
            Route::post('{promotion}/transition', [AdminPromotionController::class, 'transition'])->whereNumber('promotion');
            Route::delete('{promotion}', [AdminPromotionController::class, 'destroy'])->whereNumber('promotion');
        });

        // Product-level discount worklist: a projection over promotion targets, so it
        // shares the promotion policy instead of the `products` grant. Money always
        // comes from PricingEngine — there is no discount column to write.
        Route::prefix('product-discounts')->group(function (): void {
            Route::get('', [AdminProductDiscountController::class, 'index']);
            Route::post('bulk', [AdminProductDiscountController::class, 'bulk']);
        });

        Route::prefix('daily-offers')->group(function (): void {
            Route::get('', [AdminDailyOfferController::class, 'index']);
            Route::post('', [AdminDailyOfferController::class, 'store']);
            Route::get('{dailyOffer}', [AdminDailyOfferController::class, 'show'])->whereNumber('dailyOffer');
            Route::patch('{dailyOffer}', [AdminDailyOfferController::class, 'update'])->whereNumber('dailyOffer');
            Route::post('{dailyOffer}/transition', [AdminDailyOfferController::class, 'transition'])->whereNumber('dailyOffer');
            Route::delete('{dailyOffer}', [AdminDailyOfferController::class, 'destroy'])->whereNumber('dailyOffer');
        });

        // Coupons + reservation oversight (coupons).
        Route::middleware('can.permission:coupons')->group(function (): void {
            Route::get('coupons', [AdminCouponController::class, 'index']);
            Route::post('coupons', [AdminCouponController::class, 'store']);
            Route::get('coupons/{coupon}', [AdminCouponController::class, 'show'])->whereNumber('coupon');
            Route::patch('coupons/{coupon}', [AdminCouponController::class, 'update'])->whereNumber('coupon');
            Route::delete('coupons/{coupon}', [AdminCouponController::class, 'destroy'])->whereNumber('coupon');
            Route::get('coupon-reservations', [AdminCouponController::class, 'reservations']);
            Route::post('coupon-reservations/{reservation}/release', [AdminCouponController::class, 'release'])->whereUuid('reservation');
        });

        // Per-customer pricing (customerPricing).
        Route::middleware('can.permission:customerPricing')->group(function (): void {
            Route::get('customer-pricing', [AdminCustomerPricingController::class, 'index']);
            Route::post('customers/{customer}/pricing', [AdminCustomerPricingController::class, 'store'])->whereNumber('customer');
            Route::post('customer-assignments/{assignment}/revoke', [AdminCustomerPricingController::class, 'revoke'])->whereNumber('assignment');
        });

        // V8.3.2 §3 — practical CRM: notes, tags, follow-ups, classification.
        // (Moved out of the pricing prefix; lives at /admin/customers/* + /admin/crm/*.)

        // Tax configuration (taxConfig).
        Route::middleware('can.permission:taxConfig')->group(function (): void {
            Route::get('tax-configurations', [AdminTaxController::class, 'index']);
            Route::post('tax-configurations', [AdminTaxController::class, 'store']);
            Route::get('tax-configurations/{taxConfiguration}', [AdminTaxController::class, 'show'])->whereNumber('taxConfiguration');
            Route::patch('tax-configurations/{taxConfiguration}', [AdminTaxController::class, 'update'])->whereNumber('taxConfiguration');
        });

        // Price history ledger (pricingHistory) + stored base prices (products).
        Route::get('price-history', [AdminPriceHistoryController::class, 'index'])
            ->middleware('can.permission:pricingHistory');
        Route::post('sellables/{type}/{id}/base-price', [AdminPricingController::class, 'basePrice'])
            ->where(['type' => 'product|variant'])->whereNumber('id')
            ->middleware('can.permission:products');

        // Bulk price management — preview → confirm (bulkPrices, §30).
        Route::prefix('bulk')->middleware('can.permission:bulkPrices')->group(function (): void {
            Route::get('', [AdminBulkPriceController::class, 'index']);
            Route::post('preview', [AdminBulkPriceController::class, 'preview']);
            Route::get('{bulkOperation}', [AdminBulkPriceController::class, 'show'])->whereNumber('bulkOperation');
            Route::post('{bulkOperation}/confirm', [AdminBulkPriceController::class, 'confirm'])->whereNumber('bulkOperation');
        });

        // Price import / export (priceListImport | priceLists, §31).
        Route::prefix('imports')->middleware('can.permission:priceListImport')->group(function (): void {
            Route::post('', [AdminPriceImportController::class, 'store']);
            Route::get('', [AdminPriceImportController::class, 'index']);
            Route::get('{import}', [AdminPriceImportController::class, 'show'])->whereNumber('import');
        });
        Route::get('exports', [AdminPriceExportController::class])
            ->middleware('can.permission:priceLists');
    });

    /* -----------------------------------------------------------------
     |  CMS content (V9 §1). Authorization is per KIND: the twelve grants
     |  mirrored from KIND_CAPABILITY in client/src/lib/contentRules.ts are
     |  resolved inside ContentEngine, because only the loaded record knows
     |  which one applies. Same multi-capability precedent as
     |  /admin/pricing/preview -- the route keeps a session, the service
     |  keeps the capability. Static segments are registered before {key}.
     | -------------------------------------------------------------- */
    Route::prefix('content')->group(function (): void {
        Route::get('', [ContentController::class, 'index']);
        Route::get('completeness', [ContentController::class, 'completeness']);
        Route::get('preview', [ContentController::class, 'preview']);
        Route::post('pages', [ContentController::class, 'storePage']);
        Route::delete('pages/{slug}', [ContentController::class, 'destroyPage'])
            ->where('slug', '[a-z0-9\-]+');

        // A page key is `page:{slug}`, so the colon belongs in the pattern.
        Route::get('{key}', [ContentController::class, 'show'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::put('{key}', [ContentController::class, 'update'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::get('{key}/versions', [ContentController::class, 'versions'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::post('{key}/publish', [ContentController::class, 'publish'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::post('{key}/unpublish', [ContentController::class, 'unpublish'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::post('{key}/schedule', [ContentController::class, 'schedule'])->where('key', '[A-Za-z0-9:_\-]+');
        Route::post('{key}/revert', [ContentController::class, 'revert'])->where('key', '[A-Za-z0-9:_\-]+');
    });

    /* -----------------------------------------------------------------
     |  Media library (V9 §2) — one capability, `content.media`. Uploads are
     |  real multipart posts; a private document has no public URL anywhere in
     |  the JSON and its bytes only leave the app through /download.
     | -------------------------------------------------------------- */
    Route::prefix('media')->middleware('can.permission:content.media')->group(function (): void {
        Route::get('', [MediaController::class, 'index']);
        Route::post('', [MediaController::class, 'store'])->middleware('throttle:sensitive');
        Route::post('{media}/replace', [MediaController::class, 'replace'])->whereUuid('media');
        Route::patch('{media}', [MediaController::class, 'update'])->whereUuid('media');
        Route::get('{media}/usage', [MediaController::class, 'usage'])->whereUuid('media');
        Route::get('{media}/download', [MediaController::class, 'download'])->whereUuid('media');
        Route::delete('{media}', [MediaController::class, 'destroy'])->whereUuid('media');
    });

    /* -----------------------------------------------------------------
     |  Support inbox (V9 §3) — one capability, `chats`. Reading a thread is
     |  an access to a customer's personal data, not only a write, so
     |  ChatEngine trails the read itself. Threads are addressed by uuid for
     |  the same reason media is: a numeric id in an inbox URL enumerates
     |  every other customer's conversation.
     | -------------------------------------------------------------- */
    Route::prefix('chat')->middleware('can.permission:chats')->group(function (): void {
        Route::get('conversations', [AdminChatController::class, 'index']);
        Route::get('staff', [AdminChatController::class, 'staff']);
        Route::get('conversations/{conversation}', [AdminChatController::class, 'show'])->whereUuid('conversation');
        Route::post('conversations/{conversation}/messages', [AdminChatController::class, 'store'])->whereUuid('conversation');
        Route::patch('conversations/{conversation}', [AdminChatController::class, 'update'])->whereUuid('conversation');
    });

    /* -----------------------------------------------------------------
     |  Outbox ledger (V9 §3) — the `outbox` capability, which managers hold.
     |  Reading who was messaged and resending is support work; rewriting the
     |  copy every future customer receives is not, so templates live behind
     |  `settings` (admin-only) instead. Rows are addressed by uuid, and a
     |  resend creates a new row rather than editing the old outcome.
     | -------------------------------------------------------------- */
    Route::prefix('outbox')->middleware('can.permission:outbox')->group(function (): void {
        Route::get('', [AdminOutboxController::class, 'index']);
        Route::get('export', [AdminOutboxController::class, 'export']);
        Route::post('{message}/resend', [AdminOutboxController::class, 'resend'])->whereUuid('message');
    });

    /* Reading the copy belongs to whoever can read the ledger — the two tabs of one
     |  screen, and a manager who cannot rewrite the wording still has to see what the
     |  customer was sent. Only the save is `settings`. */
    Route::prefix('notification-templates')->group(function (): void {
        Route::get('', [AdminNotificationTemplateController::class, 'index'])
            ->middleware('can.permission:outbox');
        Route::put('{key}', [AdminNotificationTemplateController::class, 'update'])
            ->where('key', '[a-z][a-z_]{2,59}')
            ->middleware('can.permission:settings');
    });

    /* -----------------------------------------------------------------
     |  Telegram Business Notification Center — Admin Settings >
     |  Integrations > Telegram. Reading the integration state, copy and
     |  bindings belongs to whoever can read the ledger (`outbox`);
     |  installation settings, template copy and unlinking others are
     |  `settings` (admin-only). The own-chat verbs (codes, my-binding,
     |  test) need no capability beyond the group's auth+active — §4 lets
     |  any active staff account link and manage their own chat.
     | -------------------------------------------------------------- */
    Route::prefix('telegram')->group(function (): void {
        Route::get('settings', [TelegramController::class, 'show'])
            ->middleware('can.permission:outbox');
        Route::put('settings', [TelegramController::class, 'update'])
            ->middleware('can.permission:settings');

        // Dynamic Admin Configuration — bot credentials, webhook lifecycle.
        // Admin-only on purpose (telegram.credentials is NOT in manager
        // defaults): credential handling is never an ordinary manager's verb.
        Route::post('credentials', [TelegramController::class, 'saveCredentials'])
            ->middleware('can.permission:telegram.credentials');
        Route::post('verify', [TelegramController::class, 'verifyCredentials'])
            ->middleware('can.permission:telegram.credentials');
        Route::post('webhook/reconnect', [TelegramController::class, 'reconnectWebhook'])
            ->middleware('can.permission:telegram.credentials');
        Route::delete('credentials', [TelegramController::class, 'disconnectCredentials'])
            ->middleware('can.permission:telegram.credentials');

        Route::get('templates', [TelegramController::class, 'templates'])
            ->middleware('can.permission:outbox');
        Route::put('templates/{key}', [TelegramController::class, 'updateTemplate'])
            ->where('key', '[a-z][a-z_]{2,59}')
            ->middleware('can.permission:settings');
        Route::get('bindings', [TelegramController::class, 'bindings'])
            ->middleware('can.permission:outbox');
        Route::delete('bindings/{binding}', [TelegramController::class, 'revokeBinding'])
            ->whereUuid('binding')
            ->middleware('can.permission:settings');

        // Own-chat operations — any authenticated active staff member (§4).
        Route::post('codes', [TelegramController::class, 'issueCode']);
        Route::get('my-binding', [TelegramController::class, 'myBinding']);
        Route::put('my-binding', [TelegramController::class, 'updateMyPreferences']);
        Route::delete('my-binding', [TelegramController::class, 'revokeMyBinding']);
        Route::post('test', [TelegramController::class, 'sendTest']);
    });

    /* -----------------------------------------------------------------
     |  V8.3.2 §3 — Customer CRM (customers grant). Notes, tags,
     |  follow-ups and profile classification. Reads aggregate real
     |  order/payment data; nothing here fabricates a metric.
     | -------------------------------------------------------------- */
    Route::prefix('crm')->middleware('can.permission:customers')->group(function (): void {
        Route::get('customers', [AdminCustomerCrmController::class, 'indexCustomers']);
        Route::get('customers/{customer}/notes', [AdminCustomerCrmController::class, 'indexNotes'])->whereNumber('customer');
        Route::post('customers/{customer}/notes', [AdminCustomerCrmController::class, 'storeNote'])->whereNumber('customer');
        Route::delete('customers/{customer}/notes/{note}', [AdminCustomerCrmController::class, 'destroyNote'])->whereNumber('customer')->whereNumber('note');
        Route::post('customers/{customer}/notes/{note}/pin', [AdminCustomerCrmController::class, 'pinNote'])->whereNumber('customer')->whereNumber('note');
        Route::patch('customers/{customer}/profile', [AdminCustomerCrmController::class, 'updateProfile'])->whereNumber('customer');
        Route::get('customers/{customer}/profile', [AdminCustomerCrmController::class, 'showProfile'])->whereNumber('customer');

        // Directory + 360° overview. The retired browser CRM assembled these rows out of
        // IndexedDB dumps; every figure now comes from one aggregate over the real tables.
        Route::get('directory', [AdminCustomerDirectoryController::class, 'index']);
        Route::get('directory/overview', [AdminCustomerDirectoryController::class, 'overview']);
        Route::patch('customers/{customer}', [AdminCustomerDirectoryController::class, 'update'])->whereNumber('customer');

        Route::get('tags', [AdminCustomerCrmController::class, 'indexTags']);
        Route::get('customers/{customer}/tags', [AdminCustomerCrmController::class, 'indexCustomerTags'])->whereNumber('customer');
        Route::post('tags', [AdminCustomerCrmController::class, 'storeTag']);
        Route::post('customers/{customer}/tags/{tag}', [AdminCustomerCrmController::class, 'assignTag'])->whereNumber('customer')->whereNumber('tag');
        Route::delete('customers/{customer}/tags/{tag}', [AdminCustomerCrmController::class, 'detachTag'])->whereNumber('customer')->whereNumber('tag');

        Route::get('followups', [AdminCustomerCrmController::class, 'indexFollowups']);
        Route::post('followups', [AdminCustomerCrmController::class, 'storeFollowup']);
        Route::patch('followups/{followup}', [AdminCustomerCrmController::class, 'updateFollowup'])->whereNumber('followup');
        Route::delete('followups/{followup}', [AdminCustomerCrmController::class, 'destroyFollowup'])->whereNumber('followup');
    });
});
