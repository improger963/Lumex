<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\InAppNotificationResource;
use App\Models\InAppNotification;
use App\Models\User;
use App\Services\Communication\GuestAccess;
use App\Services\Communication\NotificationCenter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The customer-facing notification bell (V9 §3).
 *
 * Public by design: a guest who placed an order without an account must still see its
 * status change, and the storefront polls the bell before anybody has signed in. A 401
 * there would be worse than an empty list — the widget would treat it as an outage — so
 * an unrecognized identity answers `{}` and an empty array, exactly as
 * getInAppNotifications() does.
 *
 * Reads never authorize; they filter (audit F08). Identity comes only from the
 * Sanctum session and the GuestAccess cookie — a caller-supplied `email` or
 * `visitorId` parameter is never consulted, so claiming another recipient's
 * address or visitor id yields an empty bell, not their inbox.
 */
final class NotificationController extends Controller
{
    public function __construct(
        private readonly NotificationCenter $bell,
        private readonly GuestAccess $guestAccess,
    ) {}

    /**
     * @return JsonResponse list of bell entries, newest first (InAppNotification[])
     */
    public function index(Request $request): JsonResponse
    {
        $identity = $this->identity($request);

        return response()->json(
            $this->bell->listFor($identity)
                ->map(fn (InAppNotification $n): array => InAppNotificationResource::wire($n))
                ->all(),
        );
    }

    /**
     * One entry, opened. The client keeps the returned row and patches its cache, so the
     * response is the notification itself — with `read: true`.
     */
    public function markRead(Request $request, InAppNotification $notification): JsonResponse
    {
        $updated = $this->bell->markRead($notification, $this->identity($request));

        return response()->json(InAppNotificationResource::wire($updated));
    }

    /**
     * "Mark all read" — the count is how many actually flipped, which is what the client
     * returns and what the badge animates by.
     */
    public function readAll(Request $request): JsonResponse
    {
        return response()->json(['ok' => true, 'count' => $this->bell->markAllRead($this->identity($request))]);
    }

    /**
     * @return array{userId: int|null, email: string|null, visitorId: string|null}
     */
    private function identity(Request $request): array
    {
        return $this->bell->identity(
            $this->actor($request),
            $this->guestAccess->boundVisitorId($request),
        );
    }

    /**
     * Opportunistic session, never a requirement — the same resolution the chat widget and
     * public pricing use, so a signed-in customer's bell follows them across devices while
     * a guest's stays in the browser.
     */
    private function actor(Request $request): ?User
    {
        if ($request->user() instanceof User) {
            return $request->user();
        }

        try {
            return $request->user('sanctum');
        } catch (\Throwable) {
            return null;
        }
    }
}
