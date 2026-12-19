<?php

namespace App\Http\Controllers\Api\V1;

use App\Enums\AuditEvent;
use App\Events\EngagementEvent;
use App\Http\Controllers\Controller;
use App\Http\Resources\CallbackRequestResource;
use App\Models\CallbackRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * "Call me back" requests from the public contact form.
 *
 * POST /callbacks — guests and signed-in customers alike.
 *
 * A guest request carries its own name/phone because the whole point is that the
 * shop has something to call. When a session exists the row is additionally linked
 * to the account, which is what lets the CRM show the request without matching on a
 * phone string. Nothing is looked up, guessed or merged from other records (§6).
 */
final class CallbackController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'phone' => ['required', 'string', 'max:32'],
            'topic' => ['nullable', 'string', 'max:120'],
            'message' => ['nullable', 'string', 'max:1000'],
        ]);

        $entry = CallbackRequest::query()->create([
            'name' => trim($data['name']),
            'phone' => trim($data['phone']),
            'topic' => trim((string) ($data['topic'] ?? '')) ?: null,
            'message' => trim((string) ($data['message'] ?? '')) ?: null,
            'user_id' => $request->user()?->id,
            'status' => 'pending',
        ]);

        // Queue-only and deliberately metadata-light: the row itself is the evidence,
        // and a callback's phone number must not be copied into audit_logs.
        event(new EngagementEvent(
            audit: AuditEvent::CallbackRequested,
            broadcastType: 'review.changed',
            entityIds: [(string) $entry->id],
            actor: $request->user(),
            targetType: 'callback',
            targetId: (string) $entry->id,
            changedFields: ['callback'],
            hint: ['status' => 'pending'],
            auditMeta: ['topic' => $entry->topic, 'linked' => $entry->user_id !== null],
        ));

        return response()->json(CallbackRequestResource::make($entry)->resolve($request), 201);
    }
}
