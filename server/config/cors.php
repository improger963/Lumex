<?php

/*
|--------------------------------------------------------------------------
| Cross-Origin Resource Sharing (CORS)
|--------------------------------------------------------------------------
|
| Explicit allowlist for the first-party React SPA. Credentialed requests
| (HttpOnly session cookie) are supported, so wildcard origins are never
| used. X-Request-Id is exposed because the frontend transport logs it.
|
| `broadcasting/*` covers `POST /broadcasting/auth` — the Reverb private-channel
| authorization round-trip. The SPA (localhost:3000) calls it credentialed
| (session cookie + `X-CSRF-TOKEN`) from a different origin than the API
| (localhost:8000), so its OPTIONS preflight must be answered with the same
| allowlist; without this path the preflight carries no
| Access-Control-Allow-Origin and the browser blocks the subscribe.
|
*/

return [

    'paths' => ['api/*', 'sanctum/csrf-cookie', 'broadcasting/*'],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_values(array_filter(array_map(
        'trim',
        explode(',', (string) env('CORS_ALLOWED_ORIGINS', env('FRONTEND_URL', 'http://localhost:3000')))
    ))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => ['X-Request-Id', 'Retry-After'],

    'max_age' => 3600,

    'supports_credentials' => true,

];
