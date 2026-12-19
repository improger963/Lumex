<?php

namespace App\Actions\Payment;

use App\Models\PaymentAttempt;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * V7 Confirm bank transfer (§09).
 * Records authorized reconciliation of actually received funds.
 *
 * Evidence upload alone never confirms payment (§09); an authorized admin
 * confirms receipt here with the real received amount and bank reference.
 */
class ConfirmBankTransfer
{
    public function __construct(
        protected PaymentEngine $paymentEngine
    ) {}

    /**
     * @return array{success: bool, error: ?string}
     */
    public function handle(
        PaymentAttempt $attempt,
        User $admin,
        int $receivedMinor,
        ?string $reference = null,
        ?string $notes = null
    ): array {
        if ($attempt->intent->method_code !== 'bank_transfer') {
            return ['success' => false, 'error' => 'not_a_bank_transfer_method'];
        }

        if ($attempt->status === 'captured') {
            return ['success' => false, 'error' => 'already_confirmed'];
        }

        if ($receivedMinor <= 0) {
            return ['success' => false, 'error' => 'invalid_amount'];
        }

        // Partial payment where supported (§09): the attempt captures only the
        // received amount; the remainder stays owed on the intent.
        $captureAmount = min($receivedMinor, $attempt->amount_minor);

        return DB::transaction(function () use ($attempt, $admin, $receivedMinor, $captureAmount, $reference, $notes) {
            $attempt->provider_metadata = array_filter([
                'reference' => $reference,
                'notes' => $notes,
                'received_minor' => $receivedMinor,
                'confirmed_by_id' => $admin->id,
            ]);
            $attempt->amount_minor = $captureAmount;
            $attempt->provider_ref = $reference ?? $attempt->provider_ref;
            $attempt->save();

            $result = $this->paymentEngine->confirmPayment($attempt, $admin);

            if (! $result['success']) {
                return $result;
            }

            Log::info('Bank transfer confirmed', [
                'attempt_id' => $attempt->id,
                'order_id' => $attempt->intent->order_id,
                'admin_id' => $admin->id,
                'received_minor' => $receivedMinor,
                'captured_minor' => $captureAmount,
                'reference' => $reference,
            ]);

            return ['success' => true, 'error' => null];
        });
    }
}
