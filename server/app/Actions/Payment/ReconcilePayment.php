<?php

namespace App\Actions\Payment;

use App\Models\PaymentIntent;
use App\Models\PaymentReconciliation;
use App\Models\User;
use App\Services\Payments\PaymentEngine;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * V7 Payment reconciliation (§16/§17).
 * Records expected vs collected vs outstanding for an order and surfaces
 * discrepancies to authorized administrators.
 *
 * Discrepancies are never silently resolved and mismatched transactions are
 * never marked as successful payments (§16). Resolution is explicit (§17).
 */
class ReconcilePayment
{
    public function __construct(
        protected PaymentEngine $paymentEngine
    ) {}

    /**
     * Run a reconciliation pass for an order's intent and persist the record.
     *
     * @return array{balanced: bool, outstanding_minor: int, discrepancies: list<string>, reconciliation: PaymentReconciliation}
     */
    public function handle(PaymentIntent $intent, ?User $actor = null): array
    {
        $result = $this->paymentEngine->reconcilePayment($intent, $actor);

        return DB::transaction(function () use ($intent, $result, $actor) {
            $reconciliation = PaymentReconciliation::create([
                'order_id' => $intent->order_id,
                'scope' => 'expected_collected',
                'expected_minor' => $intent->order->total_minor,
                'collected_minor' => $intent->collected_minor,
                'outstanding_minor' => $result['outstanding_minor'],
                'refunded_minor' => $intent->refunded_minor,
                'status' => $result['balanced'] ? 'resolved' : 'open',
                'resolved_by_id' => $result['balanced'] ? ($actor?->id) : null,
                'resolved_at' => $result['balanced'] ? now() : null,
                'details' => [
                    'discrepancies' => $result['discrepancies'],
                    'intent_id' => $intent->id,
                ],
            ]);

            Log::info('Payment reconciliation performed', [
                'intent_id' => $intent->id,
                'order_id' => $intent->order_id,
                'balanced' => $result['balanced'],
                'outstanding_minor' => $result['outstanding_minor'],
                'discrepancies' => $result['discrepancies'],
            ]);

            return $result + ['reconciliation' => $reconciliation];
        });
    }

    /**
     * Explicitly resolve (or ignore) an open reconciliation record (§16/§17).
     */
    public function resolve(PaymentReconciliation $reconciliation, User $admin, bool $ignore = false, array $details = []): PaymentReconciliation
    {
        $reconciliation->update([
            'status' => $ignore ? 'ignored' : 'resolved',
            'resolved_by_id' => $admin->id,
            'resolved_at' => now(),
            'details' => array_merge($reconciliation->details ?? [], $details),
        ]);

        Log::info('Payment reconciliation resolved', [
            'reconciliation_id' => $reconciliation->id,
            'admin_id' => $admin->id,
            'ignored' => $ignore,
        ]);

        return $reconciliation->fresh();
    }
}
