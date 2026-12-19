<?php

use App\Exceptions\ApiExceptionRenderer;
use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\EnsureAccountActive;
use App\Http\Middleware\IssueCsrfCookie;
use App\Http\Middleware\LimitRequestSize;
use App\Http\Middleware\PermissionMiddleware;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\SetLocale;
use App\Http\Middleware\VerifyCsrfDoubleSubmit;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    // Every listener in app/Listeners is registered explicitly in
    // AppServiceProvider::registerEventListeners(), where the order of same-event
    // listeners is written down (the audit row is recorded before the cache is
    // invalidated, the customer notification last). Discovery is on by default and
    // would register the same 11 listeners a second time — one row per audit, one
    // email per status change — so it is switched off here rather than the explicit
    // registrations being deleted to match it.
    ->withEvents(false)
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // First-party SPA cookie authentication (Sanctum stateful guard).
        $middleware->statefulApi();

        // Pure API backend: an unauthenticated caller always gets the 401 error
        // contract, never a redirect to a named web login route that does not
        // exist here (the default guest redirect would raise
        // RouteNotFoundException → 500 for non-JSON clients).
        $middleware->redirectGuestsTo(fn () => throw new AuthenticationException('Unauthenticated.'));

        // Behind the local Docker network / a future TLS terminator only the
        // addresses listed in TRUSTED_PROXIES may set forwarding headers.
        $middleware->trustProxies(at: env('TRUSTED_PROXIES', null));

        // Global stack: these must also cover unrouted requests (404/405),
        // which never reach route middleware.
        $middleware->prepend([
            AssignRequestId::class,
            SetLocale::class,
            SecurityHeaders::class,
            LimitRequestSize::class,
        ]);

        $middleware->api(prepend: [
            IssueCsrfCookie::class,
        ]);

        $middleware->api(append: [
            'throttle:api',
        ]);

        $middleware->alias([
            'csrf.double' => VerifyCsrfDoubleSubmit::class,
            'active' => EnsureAccountActive::class,
            'can.permission' => PermissionMiddleware::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Every API failure answers with the shared machine-readable error
        // contract; traces and infrastructure details stay in the logs.
        $exceptions->render(function (Throwable $e, Request $request) {
            if ($request->is('api/*') || $request->expectsJson()) {
                return ApiExceptionRenderer::render($e, $request);
            }

            return null;
        });
    })->create();
