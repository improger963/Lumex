<?php

use App\Models\ChatConversation;
use App\Models\User;
use Illuminate\Support\Facades\Broadcast;

/*
|--------------------------------------------------------------------------
| Broadcast channel authorization
|--------------------------------------------------------------------------
|
| Channel names mirror the frontend realtime topics
| (client/src/services/realtime/types.ts): public, admin, customer.{id},
| chat.{id}. Public topics need no subscription; every private channel is
| deny-by-default until explicitly authorized below.
|
| Backend V2 enforces identity §17: an admin channel subscriber must hold at
| least one staff capability; chat and customer topics require either the
| owner or an actor with the matching `chats` / `customers` permission.
|
*/

// Default Laravel user channel (kept for framework compatibility).
Broadcast::channel('App.Models.User.{id}', function ($user, $id) {
    return (string) $user->id === (string) $id;
});

// A customer may subscribe to their own topic; staff with `customers` may
// subscribe to any customer's topic so support tools work over Reverb too.
Broadcast::channel('customer.{userId}', function (User $user, $userId) {
    return (string) $user->id === (string) $userId || $user->canPermission('customers');
});

// Admin topic: any staff member with at least one staff capability. Fine-
// grained filtering happens per-event on the client; the transport itself
// only requires a staff presence.
Broadcast::channel('admin', function (User $user) {
    return $user->isStaff();
});

// Chat topics (V9 §3): a thread is private to its participants. Staff holding
// `chats`/`inbox` subscribe to any thread — that is what the admin inbox needs. A
// customer subscribes only to a thread that belongs to their account, matched by
// uuid, so the channel name grants nothing by itself.
//
// A guest with no session cannot subscribe: Laravel authorizes private channels
// against an authenticated user, and inventing a guest identity to work around that
// would be a weaker auth surface, not a stronger one (the same reasoning is recorded
// on ChatEvent). A guest's widget therefore learns new messages from the HTTP
// responses it already makes plus a refetch, while the transcript itself stays
// readable only through the ChatAccess binding.
Broadcast::channel('chat.{conversationUuid}', function (User $user, string $conversationUuid) {
    if ($user->canPermission('chats') || $user->canPermission('inbox')) {
        return true;
    }

    $conversation = ChatConversation::query()->where('uuid', $conversationUuid)->first();

    return $conversation !== null && $conversation->user_id === $user->id;
});
