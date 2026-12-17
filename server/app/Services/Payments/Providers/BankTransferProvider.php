<?php

namespace App\Services\Payments\Providers;

use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;

/**
 * V7 Bank transfer provider adapter (§09).
 * Handles manual bank transfer payments with evidence upload and reconciliation.
 *
 * Administrator-configured bank details (§09).
 * Customer payment evidence stored privately (§09).
 * Never expose private banking documents publicly (§09).
 * Do not mark payment evidence upload as successful payment (§09).
 * Require authorized confirmation of actual received funds (§09).
 */
class BankTransferProvider implements PaymentProviderAdapter
{
    public function code(): string
    {
        return 'bank_transfer';
    }

    public function displayName(): string
    {
        return 'Bank Transfer';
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
        // Bank transfers are initialized as pending (awaiting customer evidence)
        return [
            'provider_ref' => 'BANK-'.$intent->uuid,
            'redirect_url' => null,
            'status' => 'pending',
            'raw_response' => [
                'message' => 'Awaiting bank transfer evidence',
                'bank_details' => config('lumex.payments.bank_details', []),
            ],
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
        // Bank transfers do not have automated callbacks
        return [
            'valid' => false,
            'provider_ref' => null,
            'status' => 'error',
            'amount_minor' => null,
            'currency' => null,
            'error' => 'Bank transfers do not support automated callbacks',
        ];
    }

    public function verifyWebhookSignature(array $payload, array $headers, string $signature): bool
    {
        // Bank transfers do not have webhooks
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
        // Bank transfer refunds are handled manually by finance team
        return [
            'success' => false,
            'provider_refund_ref' => null,
            'status' => 'manual_required',
            'raw_response' => ['message' => 'Bank transfer refunds must be processed manually'],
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
        // Check if bank details are configured
        $bankDetails = config('lumex.payments.bank_details', []);

        return ! empty($bankDetails['bank_name']) && ! empty($bankDetails['account_number']);
    }

    public function validateConfiguration(): array
    {
        $missing = [];
        $bankDetails = config('lumex.payments.bank_details', []);

        if (empty($bankDetails['bank_name'])) {
            $missing[] = 'lumex.payments.bank_details.bank_name';
        }

        if (empty($bankDetails['account_number'])) {
            $missing[] = 'lumex.payments.bank_details.account_number';
        }

        if (empty($bankDetails['account_name'])) {
            $missing[] = 'lumex.payments.bank_details.account_name';
        }

        return $missing;
    }
}
