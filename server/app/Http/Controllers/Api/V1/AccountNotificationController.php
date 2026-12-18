<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\NotificationPreferencesUpdateRequest;
use App\Http\Resources\OutboxMessageResource;
use App\Models\OutboxMessage;
use App\Models\User;
use App\Services\Communication\Outbox;
use App\Services\Communication\Preferences;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The account's own communication settings (V9 §3).
 *
 * Everything here is scoped to `$request->user()` with no parameter that could name
 * somebody else: the preferences row is found by user id, and the message history is
 * filtered by the identities on the account (id, email, normalized phone) inside
 * Outbox::forRecipient(). The customer's delivery log is personal data — an id in the
 * URL would turn /account/messages into a way to read strangers' email addresses.
 */
final class AccountNotificationController extends Controller
{
    /**
     * What one screen can reasonably render. Older installs accumulate rows forever, and
     * a history list is a viewer of recent traffic, not an export (§ export is the admin's
     * own endpoint).
     */
    private const HISTORY_CEILING = 200;

    public function __construct(
        private readonly Preferences $preferences,
        private readonly Outbox $outbox,
    ) {}

    public function preferences(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $row = $this->preferences->find((int) $user->id, (string) $user->email, self::phone($user));

        return response()->json($this->preferences->wire($row, $user));
    }

    public function updatePreferences(NotificationPreferencesUpdateRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $row = $this->preferences->update($user, $request->payload());

        return response()->json($this->preferences->wire($row, $user));
    }

    /**
     * The customer's own sent-message history — the same rows the admin ledger shows,
     * filtered to this recipient.
     *
     * @return JsonResponse list of OutboxMessage-shaped rows, newest first
     */
    public function messages(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $rows = $this->outbox->forRecipient((int) $user->id, (string) $user->email, self::phone($user))
            ->limit(self::HISTORY_CEILING)
            ->get();

        return response()->json(
            $rows->map(fn (OutboxMessage $message): array => OutboxMessageResource::wire($message))->all(),
        );
    }

    /** The account's stored phone, if it has one — `users.phone` is a real column. */
    private static function phone(User $user): ?string
    {
        $phone = trim((string) $user->getAttribute('phone'));

        return $phone !== '' ? $phone : null;
    }
}
