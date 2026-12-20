<?php

/*
|--------------------------------------------------------------------------
| LUMEX business configuration
|--------------------------------------------------------------------------
|
| Business-level constants that are not part of the framework skeleton.
| Authoritative timestamps stay in UTC (config/app.php); the business
| timezone below is for display, scheduling windows and reports only.
|
*/

return [

    // First-party SPA origin; CORS and signed URL generation derive from it.
    'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),

    // Display / business timezone. Storage and APIs remain UTC.
    'business_timezone' => env('LUMEX_BUSINESS_TIMEZONE', 'Asia/Yerevan'),

    // Default currency. Monetary values are stored as integer minor units
    // (luma) or fixed-precision decimals — never floating point.
    'currency' => env('LUMEX_CURRENCY', 'AMD'),

    // Primary locale is hy; ru is the secondary locale.
    'locales' => ['hy', 'ru'],

    // Fallback for requests whose locale is unsupported. Read from a stable
    // source on purpose: Translator::setLocale() also mutates app.locale.
    'default_locale' => env('APP_LOCALE', 'hy'),

    // Pagination contract for list endpoints (docs/backend/API_CONVENTIONS.md §8).
    'pagination' => [
        'per_page' => (int) env('LUMEX_PER_PAGE', 25),
        'max_per_page' => (int) env('LUMEX_MAX_PER_PAGE', 100),
    ],

    // Baseline API throttle budgets. Guests share one conservative IP-keyed
    // budget; a signed-in session gets a much larger per-user budget so normal
    // admin navigation (parallel dashboard queries, realtime-driven refetches)
    // never trips a 429. Brute-force and abuse protection stays in the
    // dedicated auth buckets (login/register/password/verification/sensitive),
    // which are never loosened here.
    'api_rate_limits' => [
        'guest_max' => (int) env('LUMEX_RATE_API_GUEST_MAX', 60),
        'authenticated_max' => (int) env('LUMEX_RATE_API_AUTH_MAX', 300),
        'auth_group_max' => (int) env('LUMEX_RATE_AUTH_GROUP_MAX', 120),
    ],

    // Maximum accepted JSON request body size in bytes (413 beyond this).
    'max_request_bytes' => (int) env('LUMEX_MAX_REQUEST_BYTES', 1_048_576),

    // Separate ceiling for multipart uploads, which the 1 MiB JSON gate would
    // otherwise reject before the upload endpoint ever ran. Each upload endpoint
    // additionally declares its own `max:` KB rule; this is the outer bound.
    'max_upload_bytes' => (int) env('LUMEX_MAX_UPLOAD_BYTES', 16_777_216),

    // CSRF double-submit contract expected by client/src/services/http/client.ts.
    'csrf' => [
        'cookie' => env('LUMEX_CSRF_COOKIE', 'lumex_csrf'),
        'header' => env('LUMEX_CSRF_HEADER', 'x-csrf-token'),
    ],

    // Temporary files older than this many hours are pruned by the scheduler.
    'temp_file_ttl_hours' => (int) env('LUMEX_TEMP_TTL_HOURS', 24),

    /*
    |----------------------------------------------------------------------
    | Identity (Backend V2)
    |----------------------------------------------------------------------
    |
    | Authentication, session, RBAC and account lifecycle knobs. Values are
    | conservative; production deployments override them via env.
    |
    */
    'auth' => [
        // Password policy enforced by App\Http\Requests\Concerns\HasPasswordRules.
        'password' => [
            'min' => (int) env('LUMEX_PASSWORD_MIN', 10),
            'max' => (int) env('LUMEX_PASSWORD_MAX', 4096),
            'require_mixed_case' => (bool) env('LUMEX_PASSWORD_MIXED_CASE', true),
            'require_number' => (bool) env('LUMEX_PASSWORD_NUMBER', true),
            'require_symbol' => (bool) env('LUMEX_PASSWORD_SYMBOL', false),
        ],

        // Session lifetimes (seconds). Idle timeout rotates with each request;
        // absolute expiry is enforced on read regardless of activity.
        'session' => [
            'idle_seconds' => (int) env('LUMEX_SESSION_IDLE_SECONDS', 7200),      // 2 h
            'absolute_seconds' => (int) env('LUMEX_SESSION_ABSOLUTE_SECONDS', 1_209_600), // 14 d
        ],

        // Reset / verification token lifetimes (minutes).
        'tokens' => [
            'password_reset_minutes' => (int) env('LUMEX_PASSWORD_RESET_TTL_MIN', 60),
            'email_verification_minutes' => (int) env('LUMEX_EMAIL_VERIFY_TTL_MIN', 1440),
        ],

        // Rate limits. Keys are Laravel RateLimiter names; the values feed
        // App\Providers\AppServiceProvider::registerAuthLimiters().
        'rate_limits' => [
            'login' => ['max' => (int) env('LUMEX_RATE_LOGIN_MAX', 5), 'decay' => (int) env('LUMEX_RATE_LOGIN_DECAY', 60)],
            'register' => ['max' => (int) env('LUMEX_RATE_REGISTER_MAX', 3), 'decay' => (int) env('LUMEX_RATE_REGISTER_DECAY', 3600)],
            'password' => ['max' => (int) env('LUMEX_RATE_PASSWORD_MAX', 5), 'decay' => (int) env('LUMEX_RATE_PASSWORD_DECAY', 3600)],
            'verification' => ['max' => (int) env('LUMEX_RATE_VERIFY_MAX', 6), 'decay' => (int) env('LUMEX_RATE_VERIFY_DECAY', 3600)],
            'sensitive' => ['max' => (int) env('LUMEX_RATE_SENSITIVE_MAX', 10), 'decay' => (int) env('LUMEX_RATE_SENSITIVE_DECAY', 60)],
        ],

        // Bootstrap admin: never enabled in production. Interactive commands
        // only (php artisan lumex:admin:create). No default password.
        'bootstrap_admin_enabled' => (bool) env('LUMEX_BOOTSTRAP_ADMIN', false),

        // Sensitive operations require a recent password confirmation.
        'confirm_password_timeout_seconds' => (int) env('LUMEX_CONFIRM_PASSWORD_TIMEOUT', 5400),
    ],

    /*
    |----------------------------------------------------------------------
    | Catalog (Backend V3)
    |----------------------------------------------------------------------
    |
    | Cache lifetimes, upload limits and import batch sizes for the product
    | catalog. Public cache entries NEVER contain confidential cost prices
    | (§24). Invalidation runs after successful DB commits (§24 / §25).
    |
    */
    'catalog' => [
        'max_depth' => (int) env('LUMEX_CATEGORY_MAX_DEPTH', 4),

        // Public catalog cache lifetimes (seconds).
        'cache' => [
            'product_ttl' => (int) env('LUMEX_CACHE_PRODUCT_TTL', 600),
            'category_ttl' => (int) env('LUMEX_CACHE_CATEGORY_TTL', 900),
            'brand_ttl' => (int) env('LUMEX_CACHE_BRAND_TTL', 900),
            'filters_ttl' => (int) env('LUMEX_CACHE_FILTERS_TTL', 120),
        ],

        // Product image upload limits (§12).
        'image_max_kb' => (int) env('LUMEX_IMAGE_MAX_KB', 8192),
        'image_max_pixels' => (int) env('LUMEX_IMAGE_MAX_PIXELS', 40_000_000),

        // Import / export (§19 / §20).
        'import_max_kb' => (int) env('LUMEX_IMPORT_MAX_KB', 20480),
        'import_batch_size' => (int) env('LUMEX_IMPORT_BATCH_SIZE', 200),
        'export_max_rows' => (int) env('LUMEX_EXPORT_MAX_ROWS', 50000),

        // Public catalog page defaults (§18).
        'per_page' => (int) env('LUMEX_CATALOG_PER_PAGE', 24),
    ],

    /*
    |----------------------------------------------------------------------
    | Inventory & Procurement (Backend V4)
    |----------------------------------------------------------------------
    |
    | Reservation lifetimes, expiry sweep cadence and cache lifetimes for
    | availability/low-stock derived reads (docs/backend/INVENTORY_ARCHITECTURE.md).
    | Balances themselves are never cached as truth — only derived
    | availability tokens and admin list summaries (§25).
    |
    */
    'inventory' => [
        // Default reservation TTL in seconds (checkout-style fencing, §10).
        'reservation_ttl' => (int) env('LUMEX_RESERVATION_TTL', 900),
        // Ceiling a caller may request; clamped in ReserveStock.
        'reservation_ttl_max' => (int) env('LUMEX_RESERVATION_TTL_MAX', 86_400),
        // How many expired reservations one sweep tick processes.
        'expiry_batch_size' => (int) env('LUMEX_RESERVATION_EXPIRY_BATCH', 500),

        // Derived-read cache lifetimes (seconds).
        'cache' => [
            'availability_ttl' => (int) env('LUMEX_CACHE_AVAILABILITY_TTL', 120),
            'lowstock_ttl' => (int) env('LUMEX_CACHE_LOWSTOCK_TTL', 120),
            'warehouse_ttl' => (int) env('LUMEX_CACHE_WAREHOUSE_TTL', 300),
            'supplier_ttl' => (int) env('LUMEX_CACHE_SUPPLIER_TTL', 300),
            'purchase_ttl' => (int) env('LUMEX_CACHE_PURCHASE_TTL', 120),
        ],

        // Inventory CSV import (§27): row caps and processing batch.
        'import_max_rows' => (int) env('LUMEX_INV_IMPORT_MAX_ROWS', 20_000),
        'import_batch_size' => (int) env('LUMEX_INV_IMPORT_BATCH_SIZE', 200),
    ],

    /*
    |----------------------------------------------------------------------
    | Pricing & Promotions (Backend V5)
    |----------------------------------------------------------------------
    |
    | Knobs for the single authoritative PricingEngine
    | (app/Services/Pricing/PricingEngine.php). Prices are stored in AMD
    | minor units (luma); tax rates live in tax_configurations rows, never
    | here — the engine fails closed when no row is configured (V5 §21).
    |
    */
    'pricing' => [
        // Quote TTL in minutes: how long a returned price quote stays valid
        // before re-pricing is required (V5 §22/§24).
        'quote_ttl_minutes' => (int) env('LUMEX_QUOTE_TTL_MINUTES', 30),

        // Pricing currency. All price_lists/coupons/tiers are AMD-only in V5;
        // the engine echoes this on every quote.
        'currency' => env('LUMEX_PRICING_CURRENCY', 'AMD'),

        // Hard ceiling on the lines a single quote/preview request may carry,
        // so a crafted payload cannot force an unbounded engine pass (V5 §22/§28).
        'max_quote_lines' => (int) env('LUMEX_MAX_QUOTE_LINES', 100),

        // Lattice step in minor units applied to discounted prices (V5 §05).
        // Money::PRICE_LATTICE_MINOR is the code-level default (10 AMD).
        'lattice_step_minor' => (int) env('LUMEX_PRICE_LATTICE_MINOR', 1_000),

        // Coupon reservation hold TTL in seconds (V5 §19). Expired holds stop
        // counting against per_user_limit without a sweeper; the sweep job
        // only materialises the released status.
        'coupon_hold_ttl' => (int) env('LUMEX_COUPON_HOLD_TTL', 900),
        'coupon_expiry_batch' => (int) env('LUMEX_COUPON_EXPIRY_BATCH', 500),

        // Price cache lifetimes (seconds, V5 §27/§34). Keys are isolated per
        // price list / customer group / revision — never shared across them.
        'cache' => [
            'quote_ttl' => (int) env('LUMEX_CACHE_QUOTE_TTL', 120),
            'catalog_ttl' => (int) env('LUMEX_CACHE_PRICE_TTL', 300),
            'promotion_ttl' => (int) env('LUMEX_CACHE_PROMOTION_TTL', 120),
        ],

        // Public price/quote endpoints (V5 §28) rate limits.
        'rate_limits' => [
            'quote' => ['max' => (int) env('LUMEX_RATE_QUOTE_MAX', 30), 'decay' => (int) env('LUMEX_RATE_QUOTE_DECAY', 60)],
            'coupon' => ['max' => (int) env('LUMEX_RATE_COUPON_MAX', 10), 'decay' => (int) env('LUMEX_RATE_COUPON_DECAY', 60)],
        ],
    ],

    /*
    |----------------------------------------------------------------------
    | Cart, checkout & orders (Backend V6)
    |----------------------------------------------------------------------
    |
    | Lifecycle knobs for the commerce engine. Carts and checkout sessions
    | expire on their own clocks; order numbers are minted from a per-day
    | sequence; guest order access tokens are high-entropy (§30). Nothing
    | here fabricates delivery or payment data (§12/§13).
    |
    */
    'orders' => [
        'currency' => env('LUMEX_CURRENCY', 'AMD'),

        // Guest carts persist this many days across refreshes (§05).
        'guest_cart_ttl_days' => (int) env('LUMEX_GUEST_CART_TTL_DAYS', 30),

        // Authenticated carts persist this many days (§06).
        'customer_cart_ttl_days' => (int) env('LUMEX_CUSTOMER_CART_TTL_DAYS', 90),

        // Checkout session hold window in seconds (§11/§14).
        'checkout_ttl' => (int) env('LUMEX_CHECKOUT_TTL', 1800),

        // Material change tolerance: a re-quote differing by more than these
        // thresholds (bps of total, or any line/qty change) forces confirmation (§14).
        'material_change_bps' => (int) env('LUMEX_MATERIAL_CHANGE_BPS', 0),

        // Minimum order subtotal in minor units (0 disables §14).
        'min_order_minor' => (int) env('LUMEX_MIN_ORDER_MINOR', 0),

        // Guest checkout: anonymous placement (§11/§30). When off, placement
        // requires an authenticated customer.
        'guest_checkout' => (bool) env('LUMEX_GUEST_CHECKOUT', true),

        /*
        | Delivery (§12). The ESTABLISHED storefront method catalog is mirrored
        | here so the server, not the browser, owns the authoritative shipping
        | line. Costs are integer minor units (1 AMD = 100 luma): 1000 AMD Yerevan
        | courier = 100000, 2500 AMD regions = 250000, pickup free. These are the
        | pre-existing configured tariffs, NOT invented. The promised DATE window
        | (cutoffs, working days, holidays, lead times) has no server engine yet:
        | CheckoutEngine returns an explicit unavailable promise and defers the
        | quotation to Backend V7 — it never fabricates a delivery date (§12/§41).
        */
        'delivery_methods' => [
            'yerevan_courier' => ['enabled' => true, 'courier' => true, 'cost_minor' => 100_000, 'free_above_minor' => 5_000_000],
            'regions_courier' => ['enabled' => true, 'courier' => true, 'cost_minor' => 250_000, 'free_above_minor' => 10_000_000],
            'pickup' => ['enabled' => true, 'courier' => false, 'cost_minor' => 0, 'free_above_minor' => 0],
        ],

        /*
        | Payment (§13). Only methods that are operationally supported WITHOUT a
        | live provider are enabled: cash / POS-on-delivery and bank transfer are
        | settled by manual reconciliation. Online providers (Idram, Telcell,
        | ArCa) are configured but `online` — V6 must not process or fake them,
        | so CheckoutEngine reports them unavailable and placement rejects them
        | until the Backend V7 payment boundary is wired (§13/§41).
        */
        'payment_methods' => [
            'cash_on_delivery' => ['enabled' => true, 'online' => false],
            'card_on_delivery' => ['enabled' => true, 'online' => false],
            'bank_transfer' => ['enabled' => true, 'online' => false],
            'idram' => ['enabled' => true, 'online' => true],
            'telcell' => ['enabled' => true, 'online' => true],
            'arca_online' => ['enabled' => true, 'online' => true],
        ],

        // Order-number prefix + digits for the customer-facing ORD number (§17).
        'order_number' => [
            'prefix' => env('LUMEX_ORDER_PREFIX', 'ORD-'),
            'pad' => (int) env('LUMEX_ORDER_PAD', 6),
        ],

        // Reservation hold at placement (seconds) — mirrors V4 inventory TTL (§24).
        'reservation_ttl' => (int) env('LUMEX_ORDER_RESERVATION_TTL', 900),

        // Expiry sweep batch sizes for scheduled jobs (§24).
        'expiry_batch' => (int) env('LUMEX_ORDER_EXPIRY_BATCH', 500),

        'cache' => [
            'cart_ttl' => (int) env('LUMEX_CACHE_CART_TTL', 60),
            'order_ttl' => (int) env('LUMEX_CACHE_ORDER_TTL', 120),
            'status_ttl' => (int) env('LUMEX_CACHE_ORDER_STATUS_TTL', 30),
        ],

        'rate_limits' => [
            'cart' => ['max' => (int) env('LUMEX_RATE_CART_MAX', 120), 'decay' => (int) env('LUMEX_RATE_CART_DECAY', 60)],
            'checkout' => ['max' => (int) env('LUMEX_RATE_CHECKOUT_MAX', 30), 'decay' => (int) env('LUMEX_RATE_CHECKOUT_DECAY', 60)],
            'place' => ['max' => (int) env('LUMEX_RATE_PLACE_MAX', 10), 'decay' => (int) env('LUMEX_RATE_PLACE_DECAY', 60)],
        ],
    ],

    /*
    |----------------------------------------------------------------------
    | Payments (Backend V7)
    |----------------------------------------------------------------------
    |
    | Payment engine configuration for centralized payment orchestration (§05).
    | Provider adapters, expiration, bank details and evidence storage.
    | Never hardcode merchant secrets (§10); use environment configuration.
    |
    */
    'payments' => [
        // Payment intent expiration in hours (§17).
        'expiration_hours' => (int) env('LUMEX_PAYMENT_EXPIRATION_HOURS', 24),

        // Disk for storing private payment evidence (§09).
        // Never expose private banking documents publicly (§09).
        'evidence_disk' => env('LUMEX_PAYMENT_EVIDENCE_DISK', 'local'),

        // Bank transfer configuration (§09).
        // Administrator-configured bank details for customer transfers.
        'bank_details' => [
            'bank_name' => env('LUMEX_BANK_NAME', ''),
            'account_number' => env('LUMEX_BANK_ACCOUNT_NUMBER', ''),
            'account_name' => env('LUMEX_BANK_ACCOUNT_NAME', ''),
            'swift_code' => env('LUMEX_BANK_SWIFT_CODE', ''),
            'instructions_hy' => env('LUMEX_BANK_INSTRUCTIONS_HY', ''),
            'instructions_ru' => env('LUMEX_BANK_INSTRUCTIONS_RU', ''),
        ],

        // Idram provider configuration (§10).
        // Keep credentials in environment configuration or approved secret-management.
        // Never hardcode merchant secrets (§10).
        'idram' => [
            'merchant_id' => env('LUMEX_IDRAM_MERCHANT_ID', ''),
            'merchant_signature' => env('LUMEX_IDRAM_MERCHANT_SIGNATURE', ''),
            'api_url' => env('LUMEX_IDRAM_API_URL', ''),
            'callback_url' => env('LUMEX_IDRAM_CALLBACK_URL', ''),
        ],

        // Card payment provider configuration (§11).
        // Prefer provider-hosted checkout or approved tokenized payment flow.
        // Never collect or store full card numbers, CVV, PIN (§11).
        'card' => [
            'provider' => env('LUMEX_CARD_PROVIDER', ''),
            'api_key' => env('LUMEX_CARD_API_KEY', ''),
            'api_secret' => env('LUMEX_CARD_API_SECRET', ''),
        ],
    ],

    /*
    |----------------------------------------------------------------------
    | Delivery (Backend V7)
    |----------------------------------------------------------------------
    |
    | Delivery engine configuration for centralized delivery orchestration (§18).
    | Quotation TTL, calendar settings, and pickup configuration.
    | Do not invent delivery prices, geographic coverage or operational schedules (§18).
    |
    */
    'delivery' => [
        // Delivery quotation TTL in hours (§23).
        'quote_ttl_hours' => (int) env('LUMEX_DELIVERY_QUOTE_TTL_HOURS', 24),

        // Business timezone for delivery scheduling (§22).
        'timezone' => env('LUMEX_BUSINESS_TIMEZONE', 'Asia/Yerevan'),

        // Default cutoff time for same-day dispatch (HH:mm format).
        'cutoff_time' => env('LUMEX_DELIVERY_CUTOFF_TIME', '16:00'),

        // Default preparation lead time in hours (§22).
        'preparation_lead_hours' => (int) env('LUMEX_DELIVERY_PREP_LEAD_HOURS', 24),
    ],

    /*
    |----------------------------------------------------------------------
    | Returns & Refunds (Backend V7)
    |----------------------------------------------------------------------
    |
    | Return policy configuration (§32-§43). The return window is merchant
    | policy, never a hardcoded legal claim (§33). Zero disables commercial
    | returns entirely. Refund amounts always derive from immutable order
    | snapshots — nothing here alters money math (§38).
    |
    */
    'returns' => [
        // Commercial return window in days after completion (§33).
        // 0 disables returns. Env-overridable merchant policy.
        'return_window_days' => (int) env('LUMEX_RETURN_WINDOW_DAYS', 14),
    ],

    /*
    |----------------------------------------------------------------------
    | CMS & media library (Backend V9)
    |----------------------------------------------------------------------
    |
    | The public site aggregate (SiteContentAssembler) is one cached document:
    | editors write through ContentEngine, which bumps a version counter so the
    | whole family misses in O(1) (§25). The TTL below only bounds staleness
    | between invalidations — a publish never waits for it.
    |
    */
    'content' => [
        'cache_ttl' => (int) env('LUMEX_CONTENT_TTL', 300),

        // How many prior revisions a content record keeps in its own history
        // (ContentRecord::MAX_VERSIONS is the hard ceiling; this is the knob).
        'history_depth' => (int) env('LUMEX_CONTENT_HISTORY', 20),

        // Media library (§02). Previews are generated non-destructively with GD;
        // a private asset never gets one, because a preview URL would be a leak.
        'media' => [
            'preview_width' => (int) env('LUMEX_MEDIA_PREVIEW_WIDTH', 1600),
            'preview_quality' => (int) env('LUMEX_MEDIA_PREVIEW_QUALITY', 82),
            'public_disk' => env('LUMEX_MEDIA_PUBLIC_DISK', 'public'),
            'private_disk' => env('LUMEX_MEDIA_PRIVATE_DISK', 'private'),
        ],
    ],

    /*
    |----------------------------------------------------------------------
    | Communication: live chat, notifications, outbox (Backend V9 §3)
    |----------------------------------------------------------------------
    |
    | Mirrors the rules the frontend already enforces in
    | client/src/lib/notifications.ts, so a direct API call cannot be laxer than
    | the UI. The server is authoritative: the client-side copies are UX
    | pre-filters, never the gate.
    |
    | `sms_enabled` defaults to false because this deployment has NO SMS gateway
    | provisioned. Outbound SMS is therefore recorded as `failed` with a reason
    | (§3: "do not simulate successful external delivery") — flipping the flag
    | without also configuring a transporter would produce exactly that lie.
    |
    */
    'communication' => [
        'chat' => [
            // sanitizePlainText / MESSAGE_TOO_LONG ceiling.
            'max_message_length' => (int) env('LUMEX_CHAT_MAX_LENGTH', 2000),
            'max_profile_name' => 80,
            'max_profile_contact' => 120,
            // checkChatRateLimit(prev, now, 10, 60_000) in the client contract.
            'rate_limit' => [
                'max' => (int) env('LUMEX_CHAT_RATE_MAX', 10),
                'window_seconds' => (int) env('LUMEX_CHAT_RATE_WINDOW', 60),
            ],
            // A second, coarser gate keyed by origin (throttle:chat). The budget
            // above is keyed by a client-generated visitorId, so one script could
            // spread it across as many ids as it likes; this one cannot be dodged.
            // Loose on purpose — a family behind one NAT is not one abuser.
            'ip_rate_limit' => [
                'max' => (int) env('LUMEX_CHAT_IP_RATE_MAX', 60),
                'decay' => (int) env('LUMEX_CHAT_IP_RATE_DECAY', 60),
            ],
            // An out-of-hours / first-contact system reply is not repeated inside
            // this cooldown, however many messages the visitor sends.
            'auto_reply_cooldown_minutes' => (int) env('LUMEX_CHAT_AUTOREPLY_COOLDOWN', 30),
            'preview_length' => (int) env('LUMEX_CHAT_PREVIEW', 120),

            /*
             * Visitor binding for a guest thread. `visitorId` is generated with
             * Math.random() in client/src/lib/notifications.ts, so it is an
             * identifier, not a secret — treating it as authorization would let
             * anyone who guesses one read another customer's support transcript.
             * A thread is therefore only readable with this HttpOnly cookie, which
             * the server issues and encrypts; SameSite=Lax also means a cross-site
             * POST cannot ride it, so the binding doubles as the CSRF defense.
             */
            'access_cookie' => env('LUMEX_CHAT_COOKIE', 'lumex_chat_access'),
            'access_ttl_days' => (int) env('LUMEX_CHAT_TTL_DAYS', 30),
        ],

        /*
         * Server-bound guest identity for the notification bell (audit F08).
         * A caller-supplied `visitorId` or `email` is an identifier, never a
         * credential. The bell therefore answers a guest only through this
         * HttpOnly cookie, which the server issues (encrypted, expiring) at
         * the moments a guest identity is genuinely established — placing a
         * guest order or opening a support thread. possession of the cookie
         * is the proof; claiming the same string in a request body is not.
         */
        'guest_access' => [
            'cookie' => env('LUMEX_GUEST_COOKIE', 'lumex_guest_access'),
            'ttl_days' => (int) env('LUMEX_GUEST_TTL_DAYS', 30),
        ],

        // DEFAULT_BUSINESS_HOURS: 09:00–19:00, Mon–Sat, Asia/Yerevan. Day numbers
        // follow JS getDay() (Sun = 0) so the admin editor and this check agree.
        'business_hours' => [
            'start' => (string) env('LUMEX_BUSINESS_HOURS_START', '09:00'),
            'end' => (string) env('LUMEX_BUSINESS_HOURS_END', '19:00'),
            'work_days' => array_values(array_filter(
                array_map(intval(...), explode(',', (string) env('LUMEX_BUSINESS_WORK_DAYS', '1,2,3,4,5,6'))),
                static fn (int $d): bool => $d >= 0 && $d <= 6,
            )),
            'timezone' => (string) env('LUMEX_BUSINESS_TIMEZONE', 'Asia/Yerevan'),
        ],

        // The durable delivery log. A message is only `sent` when a real
        // transport accepted it; failures are retried then parked with the
        // transport's own error text so the admin outbox is truthful.
        'outbox' => [
            'max_attempts' => (int) env('LUMEX_OUTBOX_MAX_ATTEMPTS', 4),
            'backoff_base_seconds' => (int) env('LUMEX_OUTBOX_BACKOFF_SECONDS', 30),
            'email_enabled' => filter_var(env('LUMEX_EMAIL_ENABLED', true), FILTER_VALIDATE_BOOLEAN),
            'sms_enabled' => filter_var(env('LUMEX_SMS_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
            // Read from env, not config('mail.*'): config files load in an
            // undefined order, so a cross-config lookup here can be null.
            'mail_from' => env('LUMEX_MAIL_FROM', env('MAIL_FROM_ADDRESS')),
            'mail_from_name' => env('LUMEX_MAIL_FROM_NAME', env('MAIL_FROM_NAME', 'Lumex')),
        ],

        /*
         * Telegram Business Notification Center.
         *
         * Staff-facing operational alerts ride the SAME durable outbox as
         * customer mail (channel `telegram`), so the ledger, retries, resends
         * and the honest `sent`/`failed` statuses are shared, not duplicated.
         *
         * `enabled` + a non-empty `bot_token` are both required for any row to
         * be created at all — an install without credentials produces no
         * notifications and no claim of delivery. Credentials live ONLY here
         * (server-side env); they are never serialized to the frontend, never
         * logged and never part of an API response. `webhook_secret` is the
         * shared secret Telegram echoes back in X-Telegram-Bot-Api-Secret-Token;
         * without it inbound webhook authenticity cannot be verified and the
         * webhook endpoint refuses every update.
         */
        'telegram' => [
            'enabled' => filter_var(env('LUMEX_TELEGRAM_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
            'bot_token' => (string) env('TELEGRAM_BOT_TOKEN', ''),
            'bot_username' => (string) env('TELEGRAM_BOT_USERNAME', ''),
            'webhook_secret' => (string) env('TELEGRAM_WEBHOOK_SECRET', ''),
            'api_url' => rtrim((string) env('TELEGRAM_API_URL', 'https://api.telegram.org'), '/'),
            // Explicit public HTTPS origin for the webhook callback (nginx/
            // tunnel hostname). Empty falls back to APP_URL — local hosts are
            // never registered as a public webhook (Dynamic Admin Config).
            'public_url' => (string) env('LUMEX_TELEGRAM_PUBLIC_URL', ''),

            // Binding codes are short-lived and single-use: an issued code dies
            // this many minutes after it is created unless consumed.
            'binding_code_ttl_minutes' => (int) env('LUMEX_TELEGRAM_BINDING_TTL_MIN', 15),

            // Storm control for operational alerts (stock, postings, failures):
            // the same event+entity within this window produces one message.
            'alert_throttle_minutes' => (int) env('LUMEX_TELEGRAM_ALERT_THROTTLE_MIN', 30),
            // Chat messages throttle per conversation on their own, tighter clock.
            'chat_throttle_minutes' => (int) env('LUMEX_TELEGRAM_CHAT_THROTTLE_MIN', 5),

            // Outbound ceiling per minute against the Bot API, so a burst of
            // domain events degrades into outbox backoff instead of 429s.
            'max_messages_per_minute' => (int) env('LUMEX_TELEGRAM_RATE_MAX', 25),

            'summary' => [
                // Daily commercial summary delivery time, business timezone.
                'time' => (string) env('LUMEX_TELEGRAM_SUMMARY_TIME', '09:00'),
                'timezone' => (string) env('LUMEX_BUSINESS_TIMEZONE', 'Asia/Yerevan'),
                // How many days ahead the supplier payment deadline sweep looks.
                'supplier_due_days' => (int) env('LUMEX_TELEGRAM_SUPPLIER_DUE_DAYS', 3),
            ],
        ],
    ],

    /*
    |----------------------------------------------------------------------
    | Finance / accounting integration (Backend V8.2)
    |----------------------------------------------------------------------
    |
    | Configurable system→account mapping (§03) and the durable posting spine
    | (§02 / §04 / §34). These are OPERATIONAL management-accounting mappings —
    | they reuse the seeded chart's machine codes and never invent statutory
    | codes. A posting FAILS CLOSED when a required logical account is unmapped,
    | missing or not postable (AccountResolver), so no journal line is ever
    | written against an unprovisioned account. Balances stay derived from
    | posted journal lines; nothing here stores a balance.
    |
    */
    'finance' => [
        // §05 — the documented operational revenue-recognition boundary.
        // Revenue is recognised at transfer of control, NOT at order creation
        // and NOT at payment receipt. Consumed by the revenue-recognition
        // posting rules (a later V8.2 increment); declared here as policy.
        'revenue_recognition_boundary' => env('LUMEX_REVENUE_RECOGNITION_BOUNDARY', 'fulfilled'),

        // §03 — logical posting account keys → chart_of_accounts machine codes.
        // Only keys whose target account genuinely exists + is postable are
        // listed. Unmapped keys fail closed at resolve time; new financial flows
        // add their key here (and a chart account via the seeder) when built.
        'account_map' => [
            'cash' => '1010',              // cash on hand
            'bank' => '1020',              // bank / settlement account
            'receivable' => '1110',        // accounts receivable (customer)
            'supplier_advance' => '1120',  // supplier advances / credits (asset)
            'customer_advance' => '2120',  // customer deposits / unearned receipts
            'inventory' => '1210',         // merchandise inventory
            'payable' => '2010',           // accounts payable (supplier)
            'grni' => '2020',              // goods received not invoiced (liability)
            'tax_payable' => '2110',       // sales tax payable
            'sales_revenue' => '4010',     // sales revenue
            'delivery_revenue' => '4020',  // shipping / delivery revenue
            'cogs' => '5000',              // cost of goods sold
            'operating_expense' => '6010', // general & administrative expense
            'opening_equity' => '3010',    // owner's equity (opening balances)
        ],

        // §04 — durable posting retry policy. A posting failure never rolls back
        // or fails the committed domain operation; the job is retried with
        // exponential backoff up to max_attempts, then parked as `failed` for
        // authorized reconciliation (pending-posting visibility).
        'posting' => [
            'max_attempts' => (int) env('LUMEX_FINANCE_MAX_ATTEMPTS', 8),
            'backoff_base_seconds' => (int) env('LUMEX_FINANCE_BACKOFF_SECONDS', 30),
            // How many due jobs one sweep tick claims.
            'sweep_batch' => (int) env('LUMEX_FINANCE_SWEEP_BATCH', 200),
        ],
    ],

];
