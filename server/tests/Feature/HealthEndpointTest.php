<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class HealthEndpointTest extends TestCase
{
    private function fakeDatabaseReachable(): void
    {
        DB::shouldReceive('connection')->andReturnSelf();
        DB::shouldReceive('select')->with('SELECT 1')->andReturn([(object) ['1' => 1]]);
    }

    public function test_liveness_reports_application_availability(): void
    {
        $response = $this->getJson('/api/v1/health/live');

        $response->assertOk()
            ->assertJson([
                'status' => 'ok',
                'service' => 'lumex-backend',
            ])
            ->assertHeader('X-Request-Id');
    }

    public function test_readiness_is_ok_when_dependencies_are_reachable(): void
    {
        $this->fakeDatabaseReachable();
        Redis::shouldReceive('connection')->with('default')->andReturnSelf();
        Redis::shouldReceive('ping')->andReturn(true);

        $response = $this->getJson('/api/v1/health/ready');

        $response->assertOk()
            ->assertJson([
                'status' => 'ok',
                'checks' => ['database' => 'ok', 'redis' => 'ok'],
            ]);
    }

    public function test_readiness_degrades_when_redis_is_unreachable(): void
    {
        $this->fakeDatabaseReachable();
        Redis::shouldReceive('connection')->with('default')->andReturnSelf();
        Redis::shouldReceive('ping')->andThrow(new \RuntimeException('connection refused'));

        $response = $this->getJson('/api/v1/health/ready');

        $response->assertStatus(503)
            ->assertJson([
                'status' => 'degraded',
                'checks' => ['database' => 'ok', 'redis' => 'fail'],
            ]);
    }

    public function test_readiness_never_exposes_credentials_or_hosts(): void
    {
        $this->fakeDatabaseReachable();
        Redis::shouldReceive('connection')->with('default')->andReturnSelf();
        Redis::shouldReceive('ping')->andReturn(true);

        $content = $this->getJson('/api/v1/health/ready')->getContent();

        $this->assertStringNotContainsString((string) config('database.connections.mysql.host'), $content);
        $this->assertStringNotContainsString((string) config('database.redis.default.password'), $content);
    }
}
