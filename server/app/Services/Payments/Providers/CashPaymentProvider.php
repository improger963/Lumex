<?php

namespace App\Services\Payments\Providers;

use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;

/**
 * V7 Cash payment provider adapter (§08).
 * Handles cash on delivery and cash at pickup workflows.
 *
 * Do not mark an order as paid merely because cash payment was selected (§08).
 * Prevent duplicate cash collection records (§08).
 * Record authorized corrections through compensating transactions (§08).
 */
class CashPaymentProvider implements PaymentProviderAdapter
{
    public function code(): string
    {
        return 'cash';
    }

    public function displayName(): string
    {
        return 'Cash Payment';
    }

    public function capabilities(): array
    {
        return [
            'supports_authorization' => false,
            'supports_capture' => false,
            'supports_partial_refunds' => false,
            'supports_webhooks' => false,
            'supports_callbacks' => false,
            'requires_redirect' => false,
        ];
    }

    public function initialize(PaymentIntent $intent, array $metadata = []): array
    {
        // Cash payments are initialized immediately as pending collection
        return [
            'provider_ref' => 'CASH-'.$intent->uuid,
            'redirect_url' => null,
            'status' => 'pending',
            'raw_response' => [],
        ];
    }

    public function retrieveStatus(PaymentAttempt $attempt): array
    {
        return [
            'status' => $attempt->status,
            'provider_ref' => $attempt->provider_ref,
            'amount_minor' => $attempt->amount_minor,
            'currency' => $attempt->intent->currency,
            'raw_response' => [],
        ];
    }

    public function processCallback(array $payload, array $headers = []): array
    {
        // Cash payments do not have callbacks
        return [
            'valid' => false,
            'provider_ref' => null,
            'status' => 'error',
            'amount_minor' => null,
            'currency' => null,
            'error' => 'Cash payments do not support callbacks',
        ];
    }

    public function verifyWebhookSignature(array $payload, array $headers, string $signature): bool
    {
        // Cash payments do not have webhooks
        return false;
    }

    public function cancel(PaymentAttempt $attempt): array
    {
        return [
            'success' => true,
            'status' => 'cancelled',
            'raw_response' => [],
        ];
    }

    public function requestRefund(PaymentIntent $intent, int $amountMinor, string $reason = ''): array
    {
        // Cash refunds are handled manually by finance team
        return [
            'success' => false,
            'provider_refund_ref' => null,
            'status' => 'manual_required',
            'raw_response' => ['message' => 'Cash refunds must be processed manually'],
        ];
    }

    public function retrieveRefundStatus(string $refundRef): array
    {
        return [
            'status' => 'unknown',
            'amount_minor' => null,
            'raw_response' => [],
        ];
    }

    public function isConfigured(): bool
    {
        // Cash is always available (no external configuration needed)
        return true;
    }

    public function validateConfiguration(): array
    {
        // No configuration required for cash
        return [];
    }
}
