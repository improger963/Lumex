<?php

use App\Enums\TelegramEventType;
use App\Exceptions\ApiException;
use App\Exceptions\ApiExceptionRenderer;
use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\EnsureAccountActive;
use App\Http\Middleware\IssueCsrfCookie;
use App\Http\Middleware\LimitRequestSize;
use App\Http\Middleware\PermissionMiddleware;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\SetLocale;
use App\Http\Middleware\VerifyCsrfDoubleSubmit;
use App\Services\Telegram\Notifier;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: '/home/lumex/Develop/Lumex/.migrate-tmp/mock/laravel')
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

        // CMS documents distinguish missing, null, and explicitly empty values.
        // Preserve authored copy; ContentDocumentValidator remains the boundary.
        $cmsRequest = fn (Request $request): bool => $request->is('api/v1/admin/content', 'api/v1/admin/content/*');
        $middleware->convertEmptyStringsToNull(except: [$cmsRequest]);
        $middleware->trimStrings(except: [$cmsRequest]);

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

        // Critical application failures (Telegram Business Notification Center
        // §2): genuine server faults alert settings-capable staff. Expected
        // outcomes — the API error contract, validation, auth, 404/405 and
        // friends — are NOT failures and never alert. The notifier's throttle
        // window collapses a fault loop into one alert, and everything here is
        // wrapped so alerting can never interfere with error handling itself.
        $exceptions->report(function (Throwable $e): void {
            $expected = $e instanceof ApiException
                || $e instanceof ValidationException
                || $e instanceof AuthenticationException
                || $e instanceof HttpExceptionInterface;

            if ($expected) {
                return;
            }

            try {
                app(Notifier::class)->notify(TelegramEventType::AppFailure, [
                    'exceptionClass' => $e::class,
                    'path' => mb_substr(request()->path(), 0, 190),
                    'message' => mb_substr($e->getMessage(), 0, 300),
                ], [
                    'entityType' => 'app_failure',
                    'entityId' => '',
                ]);
            } catch (Throwable) {
                // Alerting is best-effort; the exception is already reported.
            }
        });
    })->create();
