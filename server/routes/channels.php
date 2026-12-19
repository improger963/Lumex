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
| (client/src/services/realtime/types.ts): public, admin, admin.chats,
| admin.commerce, customer.{id}, chat.{id}. Public topics need no
| subscription; every private channel is deny-by-default until explicitly
| authorized below.
|
| Capability-level authorization (audit F09): the flat `admin` channel only
| carries non-confidential operational signals, while confidential audiences
| each get their own capability-gated channel — support transcripts ride
| `admin.chats` (chats/inbox), money and order data ride `admin.commerce`
| (orders/payments/delivery/returns/finance), and finance itself is
| admin-only. A staff member without the matching capability simply cannot
| subscribe, so confidential payloads never reach their socket.
|
| Backend V2 enforces identity §17: chat and customer topics require either
| the owner or an actor with the matching `chats` / `customers` permission.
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

// Flat admin topic: any staff member with at least one staff capability. Only
// non-confidential operational signals ride here (content, catalog, stock,
// presence, admin-only hints filtered client-side); confidential audiences
// use the capability-gated channels below (audit F09).
Broadcast::channel('admin', function (User $user) {
    return $user->isStaff();
});

// Support inbox (audit F09): full chat payloads ride here, so subscription
// requires the very capabilities the admin inbox is built on.
Broadcast::channel('admin.chats', function (User $user) {
    return $user->canPermission('chats') || $user->canPermission('inbox');
});

// Commerce/finance operations (audit F09/F10): order, payment, delivery,
// return and financial envelopes carry internal amounts and status data, so
// the channel is gated on the operations capabilities that need them.
Broadcast::channel('admin.commerce', function (User $user) {
    foreach (['orders', 'payments', 'delivery', 'returns', 'finance'] as $capability) {
        if ($user->canPermission($capability)) {
            return true;
        }
    }

    return false;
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
