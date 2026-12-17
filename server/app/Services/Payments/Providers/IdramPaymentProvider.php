<?php

namespace App\Services\Payments\Providers;

use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;

/**
 * V7 Idram payment provider adapter (§10).
 * Handles Idram merchant integration for online payments.
 *
 * Prepare using actual official merchant documentation (§10).
 * Implement supported operations only when required specifications are available (§10).
 * Keep credentials in environment configuration or approved secret-management (§10).
 * Never hardcode merchant secrets (§10).
 *
 * If official specifications or credentials are unavailable, keep the provider
 * disabled and document the exact missing requirements (§10).
 * Do not simulate successful real payments (§10).
 */
class IdramPaymentProvider implements PaymentProviderAdapter
{
    public function code(): string
    {
        return 'idram';
    }

    public function displayName(): string
    {
        return 'Idram';
    }

    public function capabilities(): array
    {
        return [
            'supports_authorization' => true,
            'supports_capture' => true,
            'supports_partial_refunds' => false,
            'supports_webhooks' => true,
            'supports_callbacks' => true,
            'requires_redirect' => true,
        ];
    }

    public function initialize(PaymentIntent $intent, array $metadata = []): array
    {
        // Check if provider is configured
        if (! $this->isConfigured()) {
            return [
                'provider_ref' => null,
                'redirect_url' => null,
                'status' => 'error',
                'raw_response' => ['error' => 'Idram provider not configured'],
            ];
        }

        // Idram initialization would call the official Idram API
        // This is a placeholder — actual implementation requires official merchant documentation
        // and credentials. Do not invent provider endpoints or request formats (§10).

        return [
            'provider_ref' => 'IDRAM-'.$intent->uuid,
            'redirect_url' => null, // Would be populated from Idram API response
            'status' => 'pending',
            'raw_response' => [
                'message' => 'Idram initialization requires official merchant API documentation',
                'missing' => $this->validateConfiguration(),
            ],
        ];
    }

    public function retrieveStatus(PaymentAttempt $attempt): array
    {
        // Would call Idram status API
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
        // Would verify Idram callback signature and process
        // Requires official Idram callback documentation

        return [
            'valid' => false,
            'provider_ref' => $payload['merchant_order_id'] ?? null,
            'status' => 'error',
            'amount_minor' => isset($payload['amount']) ? (int) ($payload['amount'] * 100) : null,
            'currency' => $payload['currency'] ?? null,
            'error' => 'Idram callback processing requires official merchant documentation',
        ];
    }

    public function verifyWebhookSignature(array $payload, array $headers, string $signature): bool
    {
        // Would verify Idram webhook signature
        // Requires official Idram webhook documentation and merchant signature key

        $merchantSignature = config('lumex.payments.idram.merchant_signature');

        if (empty($merchantSignature)) {
            return false;
        }

        // Placeholder — actual implementation requires official Idram signature algorithm
        // Do not invent provider endpoints, signature algorithms or request formats (§10)
        return false;
    }

    public function cancel(PaymentAttempt $attempt): array
    {
        // Would call Idram cancel API
        return [
            'success' => false,
            'status' => 'error',
            'raw_response' => ['error' => 'Idram cancel requires official merchant API documentation'],
        ];
    }

    public function requestRefund(PaymentIntent $intent, int $amountMinor, string $reason = ''): array
    {
        // Idram may not support partial refunds
        // Would call Idram refund API if supported

        return [
            'success' => false,
            'provider_refund_ref' => null,
            'status' => 'unsupported',
            'raw_response' => ['message' => 'Idram refund support requires official merchant documentation'],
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
        $config = config('lumex.payments.idram', []);

        // Check required configuration
        return ! empty($config['merchant_id'])
            && ! empty($config['merchant_signature'])
            && ! empty($config['api_url']);
    }

    public function validateConfiguration(): array
    {
        $missing = [];
        $config = config('lumex.payments.idram', []);

        if (empty($config['merchant_id'])) {
            $missing[] = 'LUMEX_IDRAM_MERCHANT_ID';
        }

        if (empty($config['merchant_signature'])) {
            $missing[] = 'LUMEX_IDRAM_MERCHANT_SIGNATURE';
        }

        if (empty($config['api_url'])) {
            $missing[] = 'LUMEX_IDRAM_API_URL';
        }

        if (empty($config['callback_url'])) {
            $missing[] = 'LUMEX_IDRAM_CALLBACK_URL';
        }

        return $missing;
    }
}
