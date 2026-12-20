<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\Telegram\TelegramConfig;
use App\Services\Telegram\WebhookHandler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * Telegram webhook ingress (Telegram Business Notification Center §4).
 *
 * Machine-to-machine like the payment webhooks, with one difference: the only
 * identity ever believed is the one inside a VERIFIED update. Authenticity is
 * the shared-secret header Telegram echoes back (X-Telegram-Bot-Api-Secret-
 * Token, constant-time compared); with the secret unset, or a mismatch, every
 * update is refused — an unverifiable webhook is no webhook at all.
 *
 * The response is always 200 once verified: a processing glitch must never
 * turn into a Telegram-side retry storm (§6). Handler failures are logged,
 * never surfaced.
 */
final class TelegramWebhookController extends Controller
{
    public function __construct(
        private readonly WebhookHandler $handler,
    ) {}

    public function handle(Request $request): JsonResponse
    {
        // The resolver, not raw env: the secret the REGISTERED webhook actually
        // echoes is the admin-stored one when the panel manages the bot.
        $secret = TelegramConfig::webhookSecret();

        if ($secret === '' || ! hash_equals($secret, (string) $request->header('X-Telegram-Bot-Api-Secret-Token', ''))) {
            return response()->json(['message' => 'Forbidden'], 403);
        }

        $update = $request->all();

        try {
            $this->handler->handle(is_array($update) ? $update : []);
        } catch (Throwable $e) {
            report($e);
        }

        return response()->json(['ok' => true]);
    }
}
