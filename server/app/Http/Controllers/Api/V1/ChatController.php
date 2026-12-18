<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\VisitorChatMessageRequest;
use App\Http\Requests\VisitorChatProfileRequest;
use App\Http\Requests\VisitorChatReadRequest;
use App\Models\User;
use App\Services\Communication\ChatEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Storefront support widget (V9 §3).
 *
 * Public routes: a guest must be able to write to support without an account, which
 * is how the shop has always worked. Public does not mean unauthenticated-by-accident
 * — every method here goes through ChatEngine, which refuses to show or extend a
 * thread the caller's browser is not bound to.
 *
 * The response shapes are the mock's, key for key (`conversation`, `messages`,
 * `withinWorkingHours`), so swapping the transport in v9-09 changes where the data
 * comes from and nothing about what the widget renders.
 */
final class ChatController extends Controller
{
    public function __construct(
        private readonly ChatEngine $chat,
    ) {}

    /**
     * The thread this browser owns, or an empty one. A browser with nothing to show
     * gets `{conversation: null, messages: []}` rather than a 404, because that is
     * what tells the widget to render its profile form.
     */
    public function conversation(VisitorChatReadRequest $request): JsonResponse
    {
        return response()->json($this->chat->threadForVisitor($request, $request->visitorId()));
    }

    /**
     * Save the visitor profile: create the thread, or update the bound one. Returns
     * 200 either way — the widget treats this as "the profile step succeeded", not as
     * a resource creation it has to route on.
     */
    public function startOrUpdate(VisitorChatProfileRequest $request): JsonResponse
    {
        return response()->json($this->chat->startOrUpdate($request, $request->payload(), $this->actor($request)));
    }

    public function message(VisitorChatMessageRequest $request): JsonResponse
    {
        return response()->json($this->chat->sendVisitorMessage($request, $request->payload(), $this->actor($request)));
    }

    /**
     * The widget opened, so the visitor's side is read. No body: markVisitorChatRead
     * resolves to void on the client, which then refetches through the realtime hint.
     */
    public function read(VisitorChatReadRequest $request): JsonResponse
    {
        $this->chat->markVisitorRead($request, $request->visitorId());

        return response()->json(null, 204);
    }

    /**
     * Opportunistically resolve the shopper from the stateful session without forcing
     * authentication, exactly as the public pricing surface does: a signed-in
     * customer's thread follows them across devices, a guest's stays in the cookie.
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
