<?php

namespace Tests\Feature;

use Tests\TestCase;

class ApiErrorContractTest extends TestCase
{
    public function test_unknown_route_answers_with_machine_readable_error(): void
    {
        $response = $this->getJson('/api/v1/definitely-missing');

        $response->assertStatus(404)
            ->assertJsonStructure(['statusCode', 'code', 'message', 'requestId'])
            ->assertJson([
                'statusCode' => 404,
                'code' => 'NOT_FOUND',
            ]);

        // The body requestId must match the exposed response header.
        $this->assertSame(
            $response->headers->get('X-Request-Id'),
            $response->json('requestId'),
        );
    }

    public function test_error_responses_never_leak_stack_traces(): void
    {
        $response = $this->getJson('/api/v1/definitely-missing');

        $content = (string) $response->getContent();

        $this->assertStringNotContainsString('stack', strtolower($content));
        $this->assertStringNotContainsString('vendor/', $content);
        $this->assertStringNotContainsString('SQLSTATE', $content);
    }

    public function test_every_api_response_carries_security_headers(): void
    {
        $response = $this->getJson('/api/v1/health/live');

        $response->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertHeader('X-Request-Id');
    }

    public function test_oversized_request_body_is_rejected(): void
    {
        config(['lumex.max_request_bytes' => 16]);

        $response = $this->withHeaders(['Content-Length' => '64'])
            ->postJson('/api/v1/health/live', ['payload' => str_repeat('x', 64)]);

        // The global size guard runs before routing, so 413 wins over 405.
        $response->assertStatus(413)
            ->assertJson(['code' => 'PAYLOAD_TOO_LARGE']);
    }

    public function test_error_messages_follow_request_locale_but_codes_stay_stable(): void
    {
        $hy = $this->getJson('/api/v1/definitely-missing?locale=hy');
        $ru = $this->getJson('/api/v1/definitely-missing?locale=ru');

        // The machine-readable code is identical across locales.
        $hy->assertJson(['code' => 'NOT_FOUND']);
        $ru->assertJson(['code' => 'NOT_FOUND']);

        // The human-readable message is a localized backend system message.
        $this->assertSame(__('api.errors.NOT_FOUND', [], 'hy'), $hy->json('message'));
        $this->assertSame(__('api.errors.NOT_FOUND', [], 'ru'), $ru->json('message'));
        $this->assertNotEquals($hy->json('message'), $ru->json('message'));

        // Unsupported locales fall back to the configured default (hy).
        $de = $this->getJson('/api/v1/definitely-missing?locale=de');
        $de->assertJson(['code' => 'NOT_FOUND']);
        $this->assertSame($hy->json('message'), $de->json('message'));
    }
}
