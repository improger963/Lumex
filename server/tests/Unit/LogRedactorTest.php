<?php

namespace Tests\Unit;

use App\Support\LogRedactor;
use Monolog\Level;
use Monolog\LogRecord;
use PHPUnit\Framework\TestCase;

class LogRedactorTest extends TestCase
{
    public function test_sensitive_keys_are_redacted_recursively(): void
    {
        $record = new LogRecord(
            datetime: new \DateTimeImmutable,
            channel: 'test',
            level: Level::Info,
            message: 'login attempt',
            context: [
                'email' => 'user@example.com',
                'password' => 'super-secret',
                'nested' => [
                    'token' => 'abc123',
                    'safe' => 'visible',
                ],
            ],
        );

        $redacted = (new LogRedactor)($record);

        $this->assertSame('user@example.com', $redacted->context['email']);
        $this->assertSame('[REDACTED]', $redacted->context['password']);
        $this->assertSame('[REDACTED]', $redacted->context['nested']['token']);
        $this->assertSame('visible', $redacted->context['nested']['safe']);
    }

    public function test_empty_context_passes_through(): void
    {
        $record = new LogRecord(
            datetime: new \DateTimeImmutable,
            channel: 'test',
            level: Level::Info,
            message: 'plain',
        );

        $this->assertSame($record, (new LogRedactor)($record));
    }
}
