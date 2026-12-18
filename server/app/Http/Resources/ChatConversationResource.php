<?php

namespace App\Http\Resources;

use App\Models\ChatConversation;
use App\Models\ChatMessage;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Wire shape for a support thread and its messages (V9 §3).
 *
 * Mirrors ChatConversation / ChatMessage in client/src/services/types.ts. Two
 * projections exist because one row serves two audiences: the visitor widget and
 * the staff inbox. The staff-only columns (`internalNotes`, the assignment) are
 * stripped in {@see forVisitor()}, so a visitor endpoint cannot leak them by
 * forgetting to remove a key — the safe projection is the default one.
 *
 * Ids are uuids on the wire (`id`), never the bigint: the client types them as
 * strings, and a numeric id in a URL or channel name would enumerate every other
 * customer's thread.
 *
 * @mixin ChatConversation
 */
final class ChatConversationResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public static function forVisitor(ChatConversation $c): array
    {
        // Optional keys are emitted only when they hold a value: the client types
        // them `field?: string`, so null would be a type violation on the wire even
        // though it is harmless at runtime.
        $out = [
            'id' => $c->uuid,
            'visitorId' => (string) $c->visitor_id,
            'visitorName' => (string) $c->visitor_name,
            'visitorContact' => (string) $c->visitor_contact,
            'status' => $c->status->value,
            'unreadByAdmin' => (int) $c->unread_by_admin,
            'unreadByVisitor' => (int) $c->unread_by_visitor,
            'lastMessageAt' => self::iso($c->last_message_at),
            'createdAt' => self::iso($c->created_at),
            'updatedAt' => self::iso($c->updated_at),
        ];

        foreach ([
            'userId' => $c->user_id !== null ? (string) $c->user_id : null,
            'lastMessagePreview' => $c->last_message_preview,
        ] as $key => $value) {
            if ($value !== null) {
                $out[$key] = $value;
            }
        }

        return $out;
    }

    /**
     * Staff view: everything the visitor sees, plus who owns the thread, the
     * internal note and the order it is about (§3 order-related conversations).
     *
     * @return array<string, mixed>
     */
    public static function forStaff(ChatConversation $c): array
    {
        $orderNumber = null;

        if ($c->order_id !== null) {
            // Explicit relation query rather than $c->order: a list projection eager
            // loads it (relationLoaded → no extra work), a single-thread response
            // fetches the number without tripping the no-lazy-loading rule.
            $orderNumber = $c->relationLoaded('order')
                ? $c->order?->order_number
                : $c->order()->value('order_number');
        }

        return self::forVisitor($c) + [
            'assignedManagerId' => $c->assigned_manager_id !== null ? (string) $c->assigned_manager_id : null,
            'assignedManagerName' => $c->assigned_manager_name,
            'internalNotes' => $c->internal_notes,
            // Additive to the client type: §3's order-related conversations. The id
            // is the same stringified order id the rest of the API uses, so the
            // inbox can deep-link and the storefront can prefill "about #1234".
            'orderId' => $c->order_id !== null ? (string) $c->order_id : null,
            'orderNumber' => $orderNumber,
        ];
    }

    /**
     * A message is serialized with its conversation in hand: the row only stores
     * the bigint FK, and reading `$message->conversation` per row would lazy-load
     * once per message in a thread (lazy loading is prohibited outside prod).
     *
     * @return array<string, mixed>
     */
    public static function message(ChatMessage $m, ChatConversation $c): array
    {
        return [
            'id' => $m->uuid,
            'conversationId' => $c->uuid,
            'senderRole' => $m->sender_role->value,
            'senderName' => (string) $m->sender_name,
            'text' => (string) $m->text,
            'createdAt' => self::iso($m->created_at),
        ];
    }

    /**
     * Default projection. Callers are expected to name the one they want
     * (`forVisitor` / `forStaff`); this exists so an accidental `new
     * ChatConversationResource($c)` in a response cannot become a leak. A
     * route-name heuristic is not usable here — this app never names its routes.
     *
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        /** @var ChatConversation $conversation */
        $conversation = $this->resource;

        return self::forVisitor($conversation);
    }

    private static function iso(mixed $value): string
    {
        return $value instanceof \DateTimeInterface ? $value->format(DATE_ATOM) : (string) $value;
    }
}
