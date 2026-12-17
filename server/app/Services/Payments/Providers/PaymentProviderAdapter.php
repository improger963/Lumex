<?php

namespace App\Services\Payments\Providers;

use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;

/**
 * V7 Payment provider adapter contract (§07).
 * Keep provider-specific logic outside the core PaymentEngine (§07).
 * Use official provider specifications; do not invent endpoints or signature algorithms (§07).
 * Support explicit capability declarations; do not assume every provider supports all operations (§07).
 */
interface PaymentProviderAdapter
{
    /**
     * Provider code identifier (e.g., 'idram', 'card', 'cash_on_delivery').
     */
    public function code(): string;

    /**
     * Provider display name for administrative interfaces.
     */
    public function displayName(): string;

    /**
     * Declare provider capabilities explicitly (§07).
     * Do not assume every provider supports authorization, capture or partial refunds (§07).
     *
     * @return array{
     *     supports_authorization: bool,
     *     supports_capture: bool,
     *     supports_partial_refunds: bool,
     *     supports_webhooks: bool,
     *     supports_callbacks: bool,
     *     requires_redirect: bool,
     * }
     */
    public function capabilities(): array;

    /**
     * Initialize a payment with the provider (§07).
     * Returns provider transaction reference if successful.
     *
     * @param  array  $metadata  Additional provider-specific metadata
     * @return array{
     *     provider_ref: string|null,
     *     redirect_url: string|null,
     *     status: string,
     *     raw_response: array,
     * }
     */
    public function initialize(PaymentIntent $intent, array $metadata = []): array;

    /**
     * Retrieve payment status from the provider (§07).
     *
     * @return array{
     *     status: string,
     *     provider_ref: string|null,
     *     amount_minor: int|null,
     *     currency: string|null,
     *     raw_response: array,
     * }
     */
    public function retrieveStatus(PaymentAttempt $attempt): array;

    /**
     * Process a provider callback or webhook (§07, §15).
     * Verify signature and validate payload before processing (§15).
     *
     * @param  array  $payload  Raw callback/webhook payload
     * @param  array  $headers  Request headers for signature verification
     * @return array{
     *     valid: bool,
     *     provider_ref: string|null,
     *     status: string,
     *     amount_minor: int|null,
     *     currency: string|null,
     *     error: string|null,
     * }
     */
    public function processCallback(array $payload, array $headers = []): array;

    /**
     * Verify webhook signature (§15).
     * Provider-specific signature verification algorithm.
     *
     * @param  array  $payload  Raw webhook payload
     * @param  array  $headers  Request headers
     * @param  string  $signature  Signature from request
     * @return bool True if signature is valid
     */
    public function verifyWebhookSignature(array $payload, array $headers, string $signature): bool;

    /**
     * Cancel a payment with the provider (§07).
     *
     * @return array{
     *     success: bool,
     *     status: string,
     *     raw_response: array,
     * }
     */
    public function cancel(PaymentAttempt $attempt): array;

    /**
     * Request a refund from the provider (§07, §38-§40).
     * Only if provider supports refunds.
     *
     * @param  int  $amountMinor  Refund amount in minor units
     * @param  string  $reason  Refund reason
     * @return array{
     *     success: bool,
     *     provider_refund_ref: string|null,
     *     status: string,
     *     raw_response: array,
     * }
     */
    public function requestRefund(PaymentIntent $intent, int $amountMinor, string $reason = ''): array;

    /**
     * Retrieve refund status from the provider (§07).
     *
     * @param  string  $refundRef  Provider refund reference
     * @return array{
     *     status: string,
     *     amount_minor: int|null,
     *     raw_response: array,
     * }
     */
    public function retrieveRefundStatus(string $refundRef): array;

    /**
     * Check if provider is properly configured and available (§06, §07).
     * Do not activate unconfigured providers (§06).
     */
    public function isConfigured(): bool;

    /**
     * Validate provider configuration completeness.
     * Return array of missing configuration keys.
     *
     * @return list<string>
     */
    public function validateConfiguration(): array;
}
