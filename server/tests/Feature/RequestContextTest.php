<?php

namespace Tests\Feature;

use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\SetLocale;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * Covers the centralized request context (§10) and locale resolution (§18)
 * of the API foundation.
 */
class RequestContextTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        // Probe route exercising the same middleware the api group uses.
        Route::get('api/v1/_context-probe', function (Request $request) {
            return [
                'locale' => app()->getLocale(),
                'requestId' => $request->attributes->get(AssignRequestId::ATTRIBUTE),
                'actor' => $request->user()?->id,
            ];
        })->middleware([SetLocale::class]);
    }

    public function test_request_id_is_shared_and_echoed(): void
    {
        $response = $this->getJson('/api/v1/_context-probe');

        $response->assertOk()
            ->assertHeader('X-Request-Id');

        $this->assertSame(
            $response->headers->get('X-Request-Id'),
            $response->json('requestId'),
        );
    }

    public function test_supported_locale_is_honoured(): void
    {
        $this->getJson('/api/v1/_context-probe?locale=ru')
            ->assertOk()
            ->assertJson(['locale' => 'ru']);
    }

    public function test_unsupported_locale_falls_back_to_primary(): void
    {
        $this->getJson('/api/v1/_context-probe?locale=de')
            ->assertOk()
            ->assertJson(['locale' => 'hy']);
    }

    public function test_accept_language_selects_supported_locale(): void
    {
        $this->getJson('/api/v1/_context-probe', ['Accept-Language' => 'ru,en;q=0.8'])
            ->assertOk()
            ->assertJson(['locale' => 'ru']);
    }

    public function test_client_supplied_actor_headers_are_ignored(): void
    {
        // Actor identity only ever comes from server-side authentication.
        $response = $this->getJson('/api/v1/_context-probe', [
            'X-User-Id' => '42',
            'X-Actor' => 'admin',
        ]);

        $response->assertOk()->assertJson(['actor' => null]);
    }
}
