<?php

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

// Chat topics: conversation participants are wired up in Backend V3; V2
// allows only staff holding the `chats` capability to keep parity with the
// frontend chat UI.
Broadcast::channel('chat.{conversationId}', function (User $user, $conversationId) {
    return $user->canPermission('chats') || $user->canPermission('inbox');
});
