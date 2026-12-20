<?php

namespace App\Services\Telegram;

use RuntimeException;

/**
 * The recipient stopped being eligible between enqueue and delivery — the
 * binding was revoked, the account was suspended or blocked, the capability
 * was taken away, or the category was switched off (§4).
 *
 * This is NOT a transport failure: retrying cannot fix it and the message must
 * never reach a chat that no longer may receive it. {@see
 * \App\Services\Communication\Outbox::deliver()} parks the row with this
 * reason instead of retrying, so the ledger shows the delivery stopped and
 * why — a human (resend after re-granting) is what moves it again.
 */
class TelegramAuthorizationException extends RuntimeException {}
