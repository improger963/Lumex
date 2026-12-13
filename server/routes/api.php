<?php

use App\Http\Controllers\Api\V1\HealthController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API V1 routes (prefix: /api/v1)
|--------------------------------------------------------------------------
|
| Foundation phase: only infrastructure endpoints are live. Business
| modules (auth, catalog, orders, ...) arrive in Backend V2 following the
| conventions in docs/backend/ARCHITECTURE.md and the contract map
| in docs/backend/FRONTEND_CONTRACT_MAP.md.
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
