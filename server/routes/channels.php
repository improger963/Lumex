<?php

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
| Backend V2 replaces the placeholders with full RBAC checks. Confidential
| financial / customer / auth payloads are never broadcast on public topics.
|
*/

// Default Laravel user channel (kept for framework compatibility).
Broadcast::channel('App.Models.User.{id}', function ($user, $id) {
    return (string) $user->id === (string) $id;
});

// A customer may only subscribe to their own topic.
Broadcast::channel('customer.{userId}', function ($user, $userId) {
    return (string) $user->id === (string) $userId;
});

// Admin topic: denied until RBAC lands in Backend V2.
Broadcast::channel('admin', function ($user) {
    return false;
});

// Chat topics: denied until the support module lands in Backend V2.
Broadcast::channel('chat.{conversationId}', function ($user, $conversationId) {
    return false;
});
