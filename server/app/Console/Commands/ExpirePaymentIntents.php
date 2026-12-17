<?php

namespace App\Console\Commands;

use App\Actions\Payment\Concerns\RecordsCommerceMutation;
use App\Enums\AuditEvent;
use App\Services\Payments\PaymentEngine;
use Illuminate\Console\Command;

/**
 * V7 Expire payment intents command (§17).
 * Use Laravel Scheduler and existing queues (§17).
 * Coordinate expiration with V6 order lifecycle (§17).
 *
 * Preserve COMMITTED inventory reservations until an authorized order transition releases them (§17).
 * Do not directly expire committed reservations through the ordinary cart cleanup job (§17).
 * Handle late successful payments explicitly (§17).
 */
class ExpirePaymentIntents extends Command
{
    use RecordsCommerceMutation;

    protected $signature = 'payments:expire-intents';

    protected $description = 'Expire payment intents that have passed their expiration time';

    public function __construct(
        protected PaymentEngine $paymentEngine
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $expiredIntents = $this->paymentEngine->findExpiredIntents();

        if ($expiredIntents->isEmpty()) {
            $this->info('No expired payment intents found.');

            return self::SUCCESS;
        }

        $count = 0;
        foreach ($expiredIntents as $intent) {
            try {
                $this->paymentEngine->expirePaymentIntent($intent);
                $count++;

                // §14 — every intent transition is auditable, scheduler included.
                $this->emitCommerce(
                    AuditEvent::PaymentIntentExpired,
                    'payment.intent.expired',
                    [$intent->id],
                    null,
                    targetType: 'payment_intent',
                    targetId: (string) $intent->id,
                    hint: ['orderId' => (string) $intent->order_id, 'status' => 'expired'],
                    auditMeta: ['intent_id' => (string) $intent->id],
                    customerUserId: $intent->order?->user_id,
                );

                $this->line("Expired payment intent #{$intent->id} for order #{$intent->order_id}");
            } catch (\Throwable $e) {
                $this->error("Failed to expire payment intent #{$intent->id}: {$e->getMessage()}");
            }
        }

        $this->info("Expired {$count} payment intent(s).");

        return self::SUCCESS;
    }
}
