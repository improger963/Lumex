<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiException;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Route alias `can:permission` — asserts the authenticated actor holds a
 * specific capability before the controller runs (identity §09).
 *
 * Registered in bootstrap/app.php as:
 *   $middleware->alias(['can.permission' => PermissionMiddleware::class]);
 *
 * Usage: Route::middleware(['auth:sanctum', 'can.permission:orders'])
 *
 * Deny-by-default: an anonymous request or an actor without the capability
 * receives 403 FORBIDDEN with the same shape as every other API error.
 */
final class PermissionMiddleware
{
    public function handle(Request $request, Closure $next, string $permission): Response
    {
        $user = $request->user();

        if ($user === null) {
            throw new ApiException(401, 'UNAUTHENTICATED', __('auth.unauthenticated'));
        }

        if (! $user->canPermission($permission)) {
            throw new ApiException(403, 'FORBIDDEN', __('auth.forbidden'));
        }

        return $next($request);
    }
}
