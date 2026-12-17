<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Actions\Payment\ProcessPaymentWebhook;
use App\Enums\AuditEvent;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Public payment provider webhook ingress (Backend V7 §15). Machine-to-machine:
 * no session, no CSRF exemption needed beyond the narrow callback scope. The
 * action performs provider-specific signature verification, replay protection
 * via the unique (provider, event_id) key and amount validation before any
 * status is applied — this controller only maps outcomes to honest HTTP codes.
 * Provider internals never leak through the response (§15).
 */
final class PaymentWebhookController extends Controller
{
    use RecordsCommerceMutation;

    public function __construct(
        private readonly ProcessPaymentWebhook $processWebhook,
    ) {}

    /** POST /webhooks/payments/{provider} — provider callback (§15). */
    public function handle(Request $request, string $provider): JsonResponse
    {
        $result = $this->processWebhook->handle($provider, $request);

        if (($result['error'] ?? null) === 'provider_not_registered') {
            return response()->json(['received' => false], 404);
        }

        if (($result['error'] ?? null) === 'invalid_signature') {
            // Rejection stays opaque; the provider retries on its own schedule.
            return response()->json(['received' => false], 400);
        }

        if (! ($result['success'] ?? false)) {
            return response()->json(['received' => true, 'processed' => false], 422);
        }

        if ($result['processed'] ?? false) {
            $this->emitCommerce(
                AuditEvent::PaymentWebhookProcessed,
                'payment.webhook.processed',
                [],
                null,
                targetType: 'payment_webhook',
                hint: ['provider' => $provider],
                auditMeta: ['provider_code' => $provider],
                request: $request,
            );
        }

        return response()->json(['received' => true, 'processed' => (bool) ($result['processed'] ?? false)]);
    }
}
