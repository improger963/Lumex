<?php

namespace App\Http\Controllers\Api\V1\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\AdminChatReplyRequest;
use App\Http\Requests\AdminChatUpdateRequest;
use App\Http\Resources\ChatConversationResource;
use App\Models\ChatConversation;
use App\Models\User;
use App\Services\Communication\ChatEngine;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Support inbox (V9 §3).
 *
 * Reachable only with the `chats` capability (route middleware), and every response
 * uses the staff projection of ChatConversationResource — internal notes and the
 * assignment exist here and nowhere on the visitor side.
 *
 * Opening a thread is also the read receipt: adminGetChatMessages clears
 * unread_by_admin, so the same side effect lives in show() and nothing has to be
 * called twice by the inbox.
 */
final class ChatController extends Controller
{
    public function __construct(
        private readonly ChatEngine $chat,
    ) {}

    /**
     * @return JsonResponse list of staff-shaped conversations, newest activity first
     */
    public function index(Request $request): JsonResponse
    {
        /** @var array{status?: string|null, assignedManagerId?: string|null, q?: string|null} $filters */
        $filters = [
            'status' => $request->query('status'),
            'assignedManagerId' => $request->query('assignedManagerId'),
            'q' => $request->query('q'),
        ];

        return response()->json(
            collect($this->chat->listForStaff($filters))
                ->map(fn (ChatConversation $c): array => ChatConversationResource::forStaff($c))
                ->all(),
        );
    }

    /**
     * One thread with its transcript. Opening it is the admin read receipt:
     * unread_by_admin is cleared here and the paired chat.read envelope tells the
     * visitor's side that staff has seen it.
     */
    public function show(ChatConversation $conversation): JsonResponse
    {
        return response()->json($this->chat->openThreadForStaff($conversation));
    }

    public function store(AdminChatReplyRequest $request, ChatConversation $conversation): JsonResponse
    {
        /** @var User $staff */
        $staff = $request->user();

        return response()->json(
            $this->chat->reply($conversation, $staff, (string) $request->validated('text')),
        );
    }

    public function update(AdminChatUpdateRequest $request, ChatConversation $conversation): JsonResponse
    {
        /** @var User $staff */
        $staff = $request->user();

        $updated = $this->chat->update($conversation, $staff, $request->patch());

        return response()->json(ChatConversationResource::forStaff($updated));
    }

    /**
     * Who can be handed a thread — the assignee dropdown. Capability-driven, so it
     * lists the accounts that can actually answer rather than two role names.
     */
    public function staff(): JsonResponse
    {
        return response()->json($this->chat->staffOptions());
    }
}
