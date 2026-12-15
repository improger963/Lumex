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

    // Maximum accepted JSON request body size in bytes (413 beyond this).
    'max_request_bytes' => (int) env('LUMEX_MAX_REQUEST_BYTES', 1_048_576),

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

];
