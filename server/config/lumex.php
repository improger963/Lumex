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

];
