<?php

namespace App\Actions\Payment;

use App\Models\PaymentAttempt;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * V7 Confirm cash collection (§08).
 * Records authorized cash collection with the responsible employee.
 *
 * Selecting cash never marks an order paid (§08); collection is confirmed here
 * by an authorized employee and funneled through PaymentEngine::confirmPayment.
 * Duplicate collection is prevented by the captured-status guard (§08).
 */
class ConfirmCashCollection
{
    /** @var list<string> */
    protected const CASH_METHODS = ['cash_on_delivery', 'cash_at_pickup'];

    public function __construct(
        protected PaymentEngine $paymentEngine
    ) {}

    /**
     * @return array{success: bool, error: ?string}
     */
    public function handle(PaymentAttempt $attempt, User $employee, int $collectedMinor, ?string $notes = null): array
    {
        if (! in_array($attempt->intent->method_code, self::CASH_METHODS, true)) {
            return ['success' => false, 'error' => 'not_a_cash_method'];
        }

        if ($attempt->status === 'captured') {
            return ['success' => false, 'error' => 'already_collected'];
        }

        // Authorized correction: collected amount must match the obligation (§08).
        if ($collectedMinor !== $attempt->amount_minor) {
            return ['success' => false, 'error' => 'amount_mismatch'];
        }

        return DB::transaction(function () use ($attempt, $employee, $notes) {
            $result = $this->paymentEngine->confirmPayment($attempt, $employee);

            if (! $result['success']) {
                return $result;
            }

            Log::info('Cash collection confirmed', [
                'attempt_id' => $attempt->id,
                'order_id' => $attempt->intent->order_id,
                'employee_id' => $employee->id,
                'collected_minor' => $attempt->amount_minor,
                'notes' => $notes,
            ]);

            return ['success' => true, 'error' => null];
        });
    }
}
