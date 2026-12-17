<?php

namespace App\Actions\Payment;

use App\Models\PaymentAttempt;
use App\Models\PaymentIntent;
use App\Models\PaymentWebhookEvent;
use App\Services\Payments\PaymentEngine;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * V7 Process payment webhook (§15).
 * Signature-verified, replay-safe, idempotent provider callback processing.
 *
 * Callback exemptions for machine-to-machine verification stay narrowly scoped;
 * secrets never reach logs (§15). Duplicate and out-of-order events are handled
 * via the unique (provider_code, event_id) constraint and processing status.
 */
class ProcessPaymentWebhook
{
    /** @var list<string> */
    protected const SENSITIVE_KEYS = ['card_number', 'pan', 'cvv', 'cvc', 'pin', 'secret', 'password', 'api_key'];

    public function __construct(
        protected PaymentEngine $paymentEngine
    ) {}

    /**
     * @return array{success: bool, processed: bool, error: ?string}
     */
    public function handle(string $providerCode, Request $request): array
    {
        $provider = $this->paymentEngine->getProvider($providerCode);

        if ($provider === null || ! ($provider->capabilities()['supports_webhooks'] ?? false)) {
            return ['success' => false, 'processed' => false, 'error' => 'provider_not_registered'];
        }

        $payload = $request->all();
        $headers = $request->headers->all();
        $signature = (string) $request->header('X-Payment-Signature', '');

        // §15 — provider-specific signature verification; never bypassed.
        if (! $provider->verifyWebhookSignature($payload, $headers, $signature)) {
            Log::warning('Payment webhook signature verification failed', [
                'provider' => $providerCode,
                'ip' => $request->ip(),
            ]);

            return ['success' => false, 'processed' => false, 'error' => 'invalid_signature'];
        }

        $result = $provider->processCallback($payload, $headers);

        $eventId = (string) ($payload['event_id'] ?? '');
        $eventKey = $providerCode.':'.$eventId;

        // §15 — replay protection: unique event identifier per provider.
        $existing = PaymentWebhookEvent::query()
            ->where('event_id', $eventKey)
            ->first();

        if ($existing !== null) {
            Log::info('Payment webhook already processed (idempotent)', [
                'provider' => $providerCode,
                'event_id' => $eventId,
            ]);

            return ['success' => true, 'processed' => false, 'error' => null];
        }

        if (! ($result['valid'] ?? false)) {
            PaymentWebhookEvent::create([
                'payment_intent_id' => null,
                'provider_code' => $providerCode,
                'event_id' => $eventKey,
                'event_type' => (string) ($payload['event_type'] ?? 'unknown'),
                'payload' => $this->sanitize($payload),
                'signature_hash' => hash('sha256', $signature),
                'verified_at' => now(),
                'processing_status' => 'failed',
                'error_code' => 'invalid_payload',
            ]);

            return ['success' => false, 'processed' => false, 'error' => $result['error'] ?? 'invalid_payload'];
        }

        return DB::transaction(function () use ($providerCode, $payload, $result, $eventKey, $signature) {
            // Resolve the intent from the provider reference or order reference.
            $intent = $this->resolveIntent($payload, $result['provider_ref'] ?? null);

            $event = PaymentWebhookEvent::create([
                'payment_intent_id' => $intent?->id,
                'provider_code' => $providerCode,
                'event_id' => $eventKey,
                'event_type' => (string) ($payload['event_type'] ?? 'unknown'),
                'payload' => $this->sanitize($payload),
                'signature_hash' => hash('sha256', $signature),
                'verified_at' => now(),
                'processing_status' => 'pending',
            ]);

            if ($intent === null) {
                $event->update(['processing_status' => 'ignored', 'error_code' => 'intent_not_found']);

                Log::warning('Payment webhook: intent not found', [
                    'provider' => $providerCode,
                    'provider_ref' => $result['provider_ref'] ?? null,
                ]);

                return ['success' => true, 'processed' => false, 'error' => null];
            }

            $attempt = PaymentAttempt::query()
                ->where('payment_intent_id', $intent->id)
                ->where('provider_ref', $result['provider_ref'] ?? '')
                ->latest('id')
                ->first();

            if ($attempt === null) {
                $event->update(['processing_status' => 'ignored', 'error_code' => 'attempt_not_found']);

                return ['success' => true, 'processed' => false, 'error' => null];
            }

            // §15 — amount/currency validation before applying any status.
            if (! $this->validateAmounts($intent, $result)) {
                $event->update(['processing_status' => 'failed', 'error_code' => 'amount_mismatch']);

                Log::warning('Payment webhook: amount mismatch', [
                    'intent_id' => $intent->id,
                    'expected_minor' => $intent->amount_minor - $intent->collected_minor,
                    'received_minor' => $result['amount_minor'] ?? null,
                ]);

                return ['success' => false, 'processed' => false, 'error' => 'amount_mismatch'];
            }

            if (($result['status'] ?? '') === 'captured' || ($result['status'] ?? '') === 'succeeded') {
                $this->paymentEngine->confirmPayment($attempt);
            } elseif (($result['status'] ?? '') === 'failed') {
                $this->paymentEngine->failPayment($attempt, (string) ($result['error'] ?? 'provider_failure'));
            }

            $event->update([
                'processing_status' => 'processed',
                'processed_at' => now(),
            ]);

            Log::info('Payment webhook processed', [
                'provider' => $providerCode,
                'event_id' => $eventKey,
                'intent_id' => $intent->id,
                'status' => $result['status'],
            ]);

            return ['success' => true, 'processed' => true, 'error' => null];
        });
    }

    /**
     * Resolve the intent from the callback payload (§15 — order reference validation).
     */
    protected function resolveIntent(array $payload, ?string $providerRef): ?PaymentIntent
    {
        if ($providerRef !== null) {
            $attempt = PaymentAttempt::query()
                ->where('provider_ref', $providerRef)
                ->with('intent')
                ->first();

            if ($attempt?->intent !== null) {
                return $attempt->intent;
            }
        }

        $orderRef = $payload['order_id'] ?? $payload['merchant_order_id'] ?? null;
        if ($orderRef !== null) {
            return PaymentIntent::query()
                ->where('order_id', $orderRef)
                ->latest('id')
                ->first();
        }

        return null;
    }

    /**
     * Amount/currency validation before applying provider status (§15).
     */
    protected function validateAmounts(PaymentIntent $intent, array $result): bool
    {
        $received = $result['amount_minor'] ?? null;
        if ($received === null) {
            return true; // Provider did not report an amount; trust verified status only.
        }

        if ((string) ($result['currency'] ?? $intent->currency) !== $intent->currency) {
            return false;
        }

        return $received <= $intent->amount_minor - $intent->collected_minor;
    }

    /**
     * Sanitize payload for storage (§15 — no secrets, no card data).
     */
    protected function sanitize(array $payload): array
    {
        foreach (self::SENSITIVE_KEYS as $key) {
            unset($payload[$key]);
        }

        return $payload;
    }
}
