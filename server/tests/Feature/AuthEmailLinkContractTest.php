<?php

namespace Tests\Feature;

use App\Models\User;
use App\Notifications\ResetPasswordNotification;
use App\Notifications\VerifyEmailNotification;
use Tests\TestCase;

/**
 * Guards the auth-email link contract that broke once before: the URLs built by
 * Laravel's notifications must resolve to routes the React router actually
 * declares (a `/account/...` link 404s, because that tree is auth-guarded), and
 * the one-time token must travel in the URL FRAGMENT — browsers never send a
 * fragment to the server, so it can never land in request logs.
 */
final class AuthEmailLinkContractTest extends TestCase
{
    private const TOKEN = 'aB3dE6fH9jK2mN5pQ8rS1tU4vW7xZ0cB3dE6fH9jK2mN5pQ8';

    public function test_reset_email_links_to_the_public_spa_reset_route(): void
    {
        $url = $this->resetUrl();

        $this->assertSame('/reset-password', parse_url($url, PHP_URL_PATH));
        $this->assertSame('token='.self::TOKEN, parse_url($url, PHP_URL_FRAGMENT));
        // A query string would be recorded by nginx/Laravel access logs.
        $this->assertNull(parse_url($url, PHP_URL_QUERY));
    }

    public function test_verification_email_links_to_the_public_spa_verify_route(): void
    {
        $url = $this->verifyUrl();

        $this->assertSame('/verify-email', parse_url($url, PHP_URL_PATH));
        $this->assertSame('token='.self::TOKEN, parse_url($url, PHP_URL_FRAGMENT));
        $this->assertNull(parse_url($url, PHP_URL_QUERY));
    }

    public function test_both_auth_routes_are_declared_by_the_react_router(): void
    {
        $router = @file_get_contents(base_path('../client/src/router.tsx'));

        $this->assertIsString($router, 'client/src/router.tsx must be readable from the test suite.');

        foreach (['reset-password', 'verify-email'] as $path) {
            $this->assertMatchesRegularExpression(
                '/path:\s*\''.preg_quote($path, '/').'\'/',
                $router,
                "Notification links to /{$path}, which the React router does not declare."
            );
        }
    }

    public function test_frontend_url_without_trailing_slash_stays_valid(): void
    {
        config(['lumex.frontend_url' => 'https://lumex.am/']);

        $this->assertSame('https://lumex.am/reset-password#token='.self::TOKEN, $this->resetUrl());
        $this->assertSame('https://lumex.am/verify-email#token='.self::TOKEN, $this->verifyUrl());
    }

    private function resetUrl(): string
    {
        return (new ResetPasswordNotification(self::TOKEN))
            ->toMail($this->recipient())
            ->actionUrl;
    }

    private function verifyUrl(): string
    {
        return (new VerifyEmailNotification(self::TOKEN))
            ->toMail($this->recipient())
            ->actionUrl;
    }

    private function recipient(): User
    {
        return new User([
            'name' => 'Link Contract',
            'email' => 'link-contract@example.com',
        ]);
    }
}
