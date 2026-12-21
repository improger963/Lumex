<?php

namespace App\Services\Communication;

use App\Enums\AuditEvent;
use App\Enums\ChatConversationStatus;
use App\Enums\ChatSenderRole;
use App\Enums\InAppNotificationType;
use App\Enums\Permission;
use App\Events\ChatEvent;
use App\Exceptions\ApiException;
use App\Http\Resources\ChatConversationResource;
use App\Models\ChatConversation;
use App\Models\ChatMessage;
use App\Models\ContentRecord;
use App\Models\Order;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\RateLimiter;

/**
 * The live-chat lifecycle (V9 §3): threads, messages, unread counters, assignment.
 *
 * Behaviour is the port of mockApiCommunication.ts that the storefront has run
 * since Workstream 8 — the same error codes (INVALID_CHAT_PROFILE, EMPTY_MESSAGE,
 * MESSAGE_TOO_LONG, RATE_LIMITED, CHAT_ACCESS_DENIED, INVALID_MANAGER), the same
 * 10-per-minute budget, the same 30-minute auto-reply cooldown, the same reopen and
 * unread-counter arithmetic — so swapping the transport does not change what a
 * customer experiences.
 *
 * Two things are NOT the mock's, and both are about privacy:
 *
 *  1. A visitor-side read or write needs the ChatAccess binding, not just a
 *     `visitorId`, because a Math.random() identifier cannot authorize a transcript
 *     that now lives on a shared server.
 *  2. Every mutation dispatches a PAIRED ChatEvent: one on the thread's own channel
 *     for the participants, one on `admin.chats` for the staff inbox (audit F09 —
 *     capability-gated), which must reorder and re-badge even when nobody has that
 *     thread open.
 *
 * Nothing here touches order state. `order_id` is a link the staff set (or the
 * storefront prefills) so a conversation can be read next to the order it is about;
 * the order remains owned by OrderEngine and its lifecycle still flows through
 * OrderEvent alone.
 */
final class ChatEngine
{
    public function __construct(
        private readonly ChatAccess $access,
        private readonly GuestIdentity $guestIdentity,
        private readonly WorkingHours $workingHours,
        private readonly NotificationCenter $notifications,
    ) {}

    // ----------------------------------------------------------- visitor side

    /**
     * The widget's initial read. An unbound browser legitimately has nothing to
     * show, which is NOT an error: it answers with an empty thread so the widget can
     * render its profile form instead of failing.
     *
     * @return array{conversation: array<string, mixed>|null, messages: list<array<string, mixed>>, withinWorkingHours: bool}
     */
    public function threadForVisitor(Request $request, string $visitorId): array
    {
        $conversation = $this->boundThread($request, $visitorId);

        if ($conversation === null) {
            return [
                'conversation' => null,
                'messages' => [],
                'withinWorkingHours' => $this->workingHours->isWithin(),
            ];
        }

        return $this->visitorPayload($conversation);
    }

    /**
     * Opens a thread, or updates the profile of one this browser is already bound to.
     *
     * @param  array{visitorId: string, name?: string, contact?: string, locale?: string}  $data
     * @return array{conversation: array<string, mixed>, messages: list<array<string, mixed>>, withinWorkingHours: bool}
     */
    public function startOrUpdate(Request $request, array $data, ?User $user): array
    {
        // Validated before anything is looked up: the mock rejects a bad profile
        // whether the thread is new or already exists.
        [$name, $contact] = $this->assertProfile($data);
        $visitorId = $this->assertVisitorId($data);
        $locale = $this->locale($data);

        // Audit D10 — whether this browser may be given the bell's guest binding
        // is decided BEFORE the thread is opened: a record this request creates
        // must not vouch for itself, or claiming a visitor id would be enough to
        // mint a credential for somebody else's notification bucket.
        $mayBind = $this->guestIdentity->mayBind($request, $visitorId);

        [$conversation, $isNew] = $this->resolveThread($request, $visitorId, $data, $user, requireProfile: true);

        $conversation->forceFill([
            'visitor_name' => $name,
            'visitor_contact' => $contact,
            'visitor_contact_lower' => mb_strtolower($contact),
            'locale' => $locale,
            'user_id' => $conversation->user_id ?? $user?->id,
        ])->save();

        if ($isNew) {
            ChatEvent::dispatch(
                broadcastType: null,
                conversationUuid: (string) $conversation->uuid,
                payload: [],
                actor: $user,
                audit: AuditEvent::ChatConversationOpened,
                targetId: (string) $conversation->uuid,
                auditMeta: ['visitorName' => $name, 'channel' => 'site-widget'],
            );
        }

        $this->access->queue($conversation);

        // Audit F08 — opening a thread is where a guest identity is genuinely
        // established, so the bell's server-bound cookie is issued here too:
        // staff chat replies push bell entries keyed by this visitor identity,
        // and only the cookie proves this browser owns it.
        //
        // Audit D10 — and only for a browser the server established that identity
        // for: claiming somebody else's visitor id opens a thread here but must
        // not mint the bell credential that goes with it.
        $this->guestIdentity->apply($request, (string) $conversation->visitor_id, $mayBind);

        return $this->visitorPayload($conversation);
    }

    /**
     * A customer message. Creates the thread when the widget sends the profile in the
     * same request (the mock's behaviour), otherwise it requires the binding.
     *
     * @param  array{visitorId: string, text: string, name?: string, contact?: string, locale?: string}  $data
     * @return array{conversation: array<string, mixed>, messages: list<array<string, mixed>>, withinWorkingHours: bool}
     */
    public function sendVisitorMessage(Request $request, array $data, ?User $user): array
    {
        $visitorId = $this->assertVisitorId($data);
        $text = $this->assertMessageText($data['text'] ?? null);

        $this->hitRateLimiter($visitorId);

        // Audit D10 — decided before the thread is resolved, so a thread this
        // request opens cannot vouch for the browser that opened it.
        $mayBind = $this->guestIdentity->mayBind($request, $visitorId);

        $conversation = $this->resolveThread(
            $request,
            $visitorId,
            $data,
            $user,
            requireProfile: false,
        )[0];

        // BUG-009 — the thread follows the account. Binding the authenticated
        // customer on a write (never on a plain read) is what lets
        // `private-chat.{uuid}` authorize their subscriber (routes/channels.php),
        // so a staff reply reaches the widget over Reverb instead of waiting for a
        // manual refresh. A guest thread stays unbound by design: the binding
        // cookie, not the account, owns it until someone signs in and writes.
        if ($user !== null && $conversation->user_id === null) {
            $conversation->forceFill(['user_id' => $user->id])->save();
        }

        $now = Carbon::now();
        $locale = $this->locale($data);
        $wasClosed = $conversation->status === ChatConversationStatus::Closed;

        $message = $this->record($conversation, [
            'sender_role' => ChatSenderRole::Visitor,
            'sender_name' => (string) $conversation->visitor_name,
            'sender_user_id' => $user?->id,
            'text' => $text,
            'created_at' => $now,
        ]);

        // The acknowledgement is a separate sender on purpose: it must not read as a
        // human answer, it must not be counted as one, and the cooldown below keys
        // on it. Same rule as the mock — first contact, a reopened thread, or no
        // system reply inside the cooldown window.
        $autoReply = $this->shouldAutoReply($conversation, $now, $wasClosed)
            ? $this->record($conversation, [
                'sender_role' => ChatSenderRole::System,
                'sender_name' => $this->brandName($locale),
                'text' => $this->autoReplyText($locale),
                'created_at' => $now->copy()->addMilliseconds(5),
            ])
            : null;

        $unreadByAdmin = (int) $conversation->unread_by_admin + 1;
        $unreadByVisitor = (int) $conversation->unread_by_visitor + ($autoReply !== null ? 1 : 0);

        $conversation->forceFill([
            'status' => ChatConversationStatus::Open,
            'unread_by_admin' => $unreadByAdmin,
            'unread_by_visitor' => $unreadByVisitor,
            'last_message_preview' => PlainText::preview($text, $this->previewLength()),
            'last_message_at' => $now,
        ])->save();

        $this->access->queue($conversation);

        // Audit F08 — same binding slide as startOrUpdate: every visitor-side
        // mutation re-issues the guest cookie for the thread's visitor identity.
        //
        // Audit D10 — a claimed visitor id does not mint that cookie.
        $this->guestIdentity->apply($request, $visitorId, $mayBind);

        $this->broadcast($conversation, $message, $user, [
            'unreadByAdmin' => $unreadByAdmin,
            'unreadByVisitor' => $unreadByVisitor,
        ], reopen: $wasClosed);

        return $this->visitorPayload($conversation->refresh());
    }

    /**
     * The visitor opened the widget: their side is read. Zeroes unread_by_visitor and
     * tells the other party (staff, on the thread channel) that it happened.
     *
     * @return array<string, mixed>|null
     */
    public function markVisitorRead(Request $request, string $visitorId): ?array
    {
        $conversation = $this->boundThread($request, $visitorId);

        if ($conversation === null) {
            return null;
        }

        $hadUnread = (int) $conversation->unread_by_visitor > 0;

        if ($hadUnread) {
            $conversation->forceFill(['unread_by_visitor' => 0])->save();

            // BUG-009: the receipt rides an actual counter transition only. A read
            // with nothing to clear carries no information, and re-broadcasting it
            // would echo chat.read back into every inbox refetch of this thread.
            $this->broadcastRead($conversation, 'visitor');
        }

        return ChatConversationResource::forVisitor($conversation);
    }

    // -------------------------------------------------------------- staff side

    /**
     * The inbox. Filters mirror adminGetChatConversations: status, assignee and a
     * free-text query across the four fields a manager actually searches.
     *
     * @param  array{status?: string|null, assignedManagerId?: string|null, q?: string|null}  $filters
     * @return list<ChatConversation>
     */
    public function listForStaff(array $filters): array
    {
        $search = trim((string) ($filters['q'] ?? ''));
        $managerId = filter_var($filters['assignedManagerId'] ?? null, FILTER_VALIDATE_INT);

        return ChatConversation::query()
            ->with('order:id,order_number')
            ->status($filters['status'] ?? null)
            ->when($managerId, fn ($query) => $query->where('assigned_manager_id', $managerId))
            ->when($search !== '', function ($query) use ($search): void {
                $like = '%'.addcslashes($search, '\\%_').'%';

                $query->where(function ($inner) use ($like): void {
                    foreach (['visitor_name', 'visitor_contact', 'last_message_preview', 'internal_notes'] as $column) {
                        $inner->orWhere($column, 'like', $like);
                    }
                });
            })
            ->orderByDesc('last_message_at')
            ->orderByDesc('id')
            ->get()
            ->all();
    }

    /**
     * Opens a thread for a manager, which is also the read receipt: the admin unread
     * counter is cleared here, exactly like adminGetChatMessages.
     *
     * @return array{conversation: array<string, mixed>, messages: list<array<string, mixed>>}
     */
    public function openThreadForStaff(ChatConversation $conversation): array
    {
        $hadUnread = (int) $conversation->unread_by_admin > 0;

        if ($hadUnread) {
            $conversation->forceFill(['unread_by_admin' => 0])->save();
        }

        $messages = $this->messages($conversation);

        // BUG-009: the staff receipt rides an actual counter transition only.
        // Broadcasting on every GET made the transcript refetch re-broadcast
        // chat.read, which the inbox treats as "this thread changed, refetch"
        // — a GET↔broadcast echo loop that floods the API while a manager has
        // the thread open. With the counter already clear there is nothing new
        // for the visitor's read receipt to say.
        if ($hadUnread) {
            $this->broadcastRead($conversation, 'staff', audit: true);
        }

        return [
            'conversation' => ChatConversationResource::forStaff($conversation),
            'messages' => $messages,
        ];
    }

    /**
     * A manager's answer. Creates the thread-side notification the customer's bell
     * shows (§3 "admin notifications") and reopens a closed thread, because an
     * answer to a customer is never filed into a closed queue.
     *
     * @return array{conversation: array<string, mixed>, message: array<string, mixed>}
     */
    public function reply(ChatConversation $conversation, User $staff, string $text): array
    {
        $clean = PlainText::sanitize($text, $this->maxLength());

        if ($clean === '') {
            throw new ApiException(400, 'EMPTY_MESSAGE', 'Reply text cannot be empty');
        }

        $now = Carbon::now();

        $message = $this->record($conversation, [
            'sender_role' => ChatSenderRole::Admin,
            'sender_name' => (string) $staff->name,
            'sender_user_id' => $staff->id,
            'text' => $clean,
            'created_at' => $now,
        ]);

        $unreadByVisitor = (int) $conversation->unread_by_visitor + 1;

        $conversation->forceFill([
            'status' => ChatConversationStatus::Open,
            'unread_by_admin' => 0,
            'unread_by_visitor' => $unreadByVisitor,
            'last_message_preview' => PlainText::preview($clean, $this->previewLength()),
            'last_message_at' => $now,
        ])->save();

        $preview = PlainText::preview($clean, $this->previewLength());

        $this->notifications->push(
            InAppNotificationType::ChatReply,
            title: [
                'hy' => 'Պատասխան չատում · '.$staff->name,
                'ru' => 'Ответ в чате · '.$staff->name,
            ],
            body: ['hy' => $preview, 'ru' => $preview],
            options: [
                'userId' => $conversation->user_id,
                'visitorId' => $conversation->visitor_id,
                'linkUrl' => '#open-chat',
                'relatedEntityId' => (string) $conversation->uuid,
                'relatedEntityType' => 'chat',
                'actor' => $staff,
            ],
        );

        $this->broadcast($conversation, $message, $staff, [
            'unreadByAdmin' => 0,
            'unreadByVisitor' => $unreadByVisitor,
        ]);

        return [
            'conversation' => ChatConversationResource::forStaff($conversation),
            'message' => ChatConversationResource::message($message, $conversation),
        ];
    }

    /**
     * Status, assignee, the internal note and the order the thread is about (§3
     * order-related conversations). Keys are presence-sensitive: an omitted
     * `internalNotes` leaves the note alone, an explicit empty string clears it (an
     * editor must be able to delete what they typed), and the same applies to the
     * order link.
     *
     * Linking never writes to the order. `orders` remains owned by OrderEngine; this
     * column only says which conversation is ABOUT that order, so the inbox can
     * deep-link and support can read both side by side.
     *
     * @param  array{status?: string|null, assignedManagerId?: string|null, internalNotes?: string|null, orderId?: string|null}  $patch
     */
    public function update(ChatConversation $conversation, User $staff, array $patch): ChatConversation
    {
        $changed = [];
        $before = [
            'status' => $conversation->status->value,
            'assignedManagerId' => $conversation->assigned_manager_id !== null ? (string) $conversation->assigned_manager_id : null,
            'orderId' => $conversation->order_id !== null ? (string) $conversation->order_id : null,
        ];

        $status = $patch['status'] ?? null;

        if ($status !== null && $status !== '' && $status !== $conversation->status->value) {
            $conversation->status = ChatConversationStatus::from($status);
            $changed[] = 'status';
        }

        if (array_key_exists('assignedManagerId', $patch)) {
            $target = $patch['assignedManagerId'];

            if ($target === null || $target === '') {
                $conversation->assigned_manager_id = null;
                $conversation->assigned_manager_name = null;
            } else {
                $manager = $this->assertAssignableStaff((string) $target);
                $conversation->assigned_manager_id = $manager->id;
                $conversation->assigned_manager_name = (string) $manager->name;
            }

            $changed[] = 'assignedManagerId';
        }

        if (array_key_exists('internalNotes', $patch)) {
            $note = PlainText::sanitize((string) ($patch['internalNotes'] ?? ''), $this->maxLength());
            $conversation->internal_notes = $note !== '' ? $note : null;
            $changed[] = 'internalNotes';
        }

        if (array_key_exists('orderId', $patch)) {
            $target = $patch['orderId'];
            $orderId = $target === null || $target === '' ? null : (int) $target;

            if ($orderId !== $conversation->order_id) {
                if ($orderId !== null && ! Order::query()->whereKey($orderId)->exists()) {
                    throw new ApiException(422, 'INVALID_ORDER', 'Selected order does not exist');
                }

                $conversation->order_id = $orderId;
                $changed[] = 'orderId';
            }
        }

        if ($changed === []) {
            return $conversation;
        }

        $conversation->save();

        $after = [
            'status' => $conversation->status->value,
            'assignedManagerId' => $conversation->assigned_manager_id !== null ? (string) $conversation->assigned_manager_id : null,
            'orderId' => $conversation->order_id !== null ? (string) $conversation->order_id : null,
        ];

        $audit = match (true) {
            in_array('status', $changed, true) => AuditEvent::ChatConversationStatusChanged,
            in_array('assignedManagerId', $changed, true) => AuditEvent::ChatConversationAssigned,
            default => AuditEvent::ChatConversationUpdated,
        };

        $meta = ['before' => $before, 'after' => $after, 'visitorName' => $conversation->visitor_name];
        $readAt = Carbon::now()->toIso8601String();
        $payload = [
            'conversationId' => (string) $conversation->uuid,
            'visitorId' => (string) $conversation->visitor_id,
            'readerRole' => 'staff',
            'readAt' => $readAt,
        ];

        ChatEvent::dispatch(
            broadcastType: 'chat.read',
            conversationUuid: (string) $conversation->uuid,
            payload: $payload,
            actor: $staff,
            audit: $audit,
            targetId: (string) $conversation->uuid,
            changedFields: $changed,
            auditMeta: $meta,
        );

        ChatEvent::dispatch(
            broadcastType: 'chat.read',
            conversationUuid: (string) $conversation->uuid,
            payload: $payload,
            forAdminInbox: true,
            actor: $staff,
            changedFields: $changed,
        );

        return $conversation;
    }

    /**
     * Who may be handed a conversation: an active account that can actually answer
     * one. Capability-first, not role-name-first, so a custom support role is
     * assignable even though it is not literally called "manager".
     *
     * @return list<array{id: string, name: string, role: string}>
     */
    public function staffOptions(): array
    {
        return User::query()
            ->active()
            ->staff()
            ->with('roles')
            ->orderBy('name')
            ->get()
            ->filter(fn (User $user): bool => $user->canPermission(Permission::CHATS))
            ->map(fn (User $user): array => [
                'id' => (string) $user->id,
                'name' => (string) $user->name,
                'role' => $user->primaryRole(),
            ])
            ->all();
    }

    /** @throws ApiException 400 INVALID_MANAGER */
    public function assertAssignableStaff(string $userId): User
    {
        $manager = User::query()->with('roles')->find($userId);

        // "Not staff" covers the blocked account too: handing a thread to somebody
        // who cannot sign in would strand it, and the error code the client already
        // knows is the same one.
        if ($manager === null || $manager->isBlocked() || ! $manager->canPermission(Permission::CHATS)) {
            throw new ApiException(400, 'INVALID_MANAGER', 'Selected assignee is not staff');
        }

        return $manager;
    }

    // ------------------------------------------------------------- internals

    /**
     * The thread this browser may act on, or null. The cookie names the thread and
     * the request must name the same visitor; a signed-in owner of the thread may
     * also rebind it (a customer on a second device is still that customer).
     */
    private function boundThread(Request $request, string $visitorId): ?ChatConversation
    {
        $uuid = $this->access->boundConversationId($request);

        if ($uuid === null) {
            return null;
        }

        $conversation = ChatConversation::query()->where('uuid', $uuid)->first();

        if ($conversation === null) {
            return null;
        }

        if ((string) $conversation->visitor_id === $visitorId) {
            return $conversation;
        }

        $user = $request->user();

        if ($user !== null && $conversation->user_id === $user->id) {
            $conversation->forceFill(['visitor_id' => $visitorId])->save();

            return $conversation;
        }

        return null;
    }

    /**
     * Locate the thread for this visitor, or open one. The privacy gate lives here
     * (audit S02): an existing thread with content may only be re-bound by this
     * browser (cookie) or by its authenticated owner (session). Knowing the contact
     * the thread was opened with is NOT a credential — contact knowledge alone
     * never re-binds or reveals a transcript. A thread that exists but is not
     * claimable is refused; an EMPTY shell (opened, never messaged) is not adopted
     * either — its profile fields would leak the original visitor's name and
     * contact — so the caller gets a fresh thread instead.
     *
     * @param  array{visitorId: string, name?: string, contact?: string, locale?: string}  $data
     * @return array{0: ChatConversation, 1: bool} the thread, and whether it was opened here
     *
     * @throws ApiException 400 CHAT_PROFILE_REQUIRED | 403 CHAT_ACCESS_DENIED
     */
    private function resolveThread(
        Request $request,
        string $visitorId,
        array $data,
        ?User $user,
        bool $requireProfile,
    ): array {
        $bound = $this->boundThread($request, $visitorId);

        if ($bound !== null) {
            return [$bound, false];
        }

        $existing = $this->latestForVisitor($visitorId, $user);

        if ($existing === null) {
            // No thread to attach to, so the request has to carry a usable identity.
            // Same rule, two codes: startOrUpdateVisitorChat answers
            // INVALID_CHAT_PROFILE, sendVisitorChatMessage CHAT_PROFILE_REQUIRED.
            [$name, $contact] = $this->assertProfile($data, $requireProfile ? 'INVALID_CHAT_PROFILE' : 'CHAT_PROFILE_REQUIRED');

            return [$this->open($visitorId, $user, $name, $contact, $this->locale($data)), true];
        }

        if ($this->access->verifies($request, $existing)) {
            return [$existing, false];
        }

        if ($user !== null && $existing->user_id === $user->id) {
            $existing->forceFill(['visitor_id' => $visitorId])->save();
            $this->access->queue($existing);

            return [$existing, false];
        }

        // Audit S02 — no capability, no access. Contact knowledge was once
        // accepted here as a recovery proof; it is knowledge, not a credential,
        // and the transcript stays closed. Verified recovery (OTP / account
        // linkage) is a separate product flow, deliberately not improvised on
        // this surface.
        $hasTranscript = ChatMessage::query()->where('conversation_id', $existing->id)->exists();

        if ($hasTranscript) {
            throw new ApiException(
                403,
                'CHAT_ACCESS_DENIED',
                'This browser is not bound to the existing support conversation. Start a new conversation, or sign in with the account that opened it.',
            );
        }

        // An empty shell carries the original visitor's profile (name/contact),
        // so adopting it would leak that profile to whoever claims the visitor
        // id. A fresh thread is the safe answer for a browser that lost its cookie.
        [$name, $contact] = $this->assertProfile($data, $requireProfile ? 'INVALID_CHAT_PROFILE' : 'CHAT_PROFILE_REQUIRED');

        return [$this->open($visitorId, $user, $name, $contact, $this->locale($data)), true];
    }

    private function open(string $visitorId, ?User $user, string $name, string $contact, string $locale): ChatConversation
    {
        return ChatConversation::query()->create([
            'visitor_id' => $visitorId,
            'user_id' => $user?->id,
            'visitor_name' => $name,
            'visitor_contact' => $contact,
            'visitor_contact_lower' => mb_strtolower($contact),
            'status' => ChatConversationStatus::Open,
            'locale' => $locale,
            'unread_by_admin' => 0,
            'unread_by_visitor' => 0,
            'last_message_at' => Carbon::now(),
        ]);
    }

    private function latestForVisitor(string $visitorId, ?User $user): ?ChatConversation
    {
        /** @var ChatConversation|null $byVisitor */
        $byVisitor = ChatConversation::query()
            ->where('visitor_id', $visitorId)
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->first();

        if ($byVisitor !== null || $user === null) {
            return $byVisitor;
        }

        // A signed-in customer keeps their history across devices: their thread is
        // found by account, not only by the id this particular browser generated.
        return ChatConversation::query()
            ->where('user_id', $user->id)
            ->orderByDesc('updated_at')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * @param  array{visitorId?: mixed, name?: mixed, contact?: mixed}  $data
     * @return array{0: string, 1: string}
     *
     * @throws ApiException
     */
    private function assertProfile(array $data, string $errorCode = 'INVALID_CHAT_PROFILE'): array
    {
        $name = PlainText::sanitize((string) ($data['name'] ?? ''), (int) config('lumex.communication.chat.max_profile_name', 80));
        $contact = PlainText::sanitize((string) ($data['contact'] ?? ''), (int) config('lumex.communication.chat.max_profile_contact', 120));

        if (mb_strlen($name) < 2 || mb_strlen($contact) < 4) {
            throw new ApiException(400, $errorCode, $errorCode === 'CHAT_PROFILE_REQUIRED'
                ? 'Please enter your name and contact first'
                : 'Name and contact are required');
        }

        return [$name, $contact];
    }

    private function assertVisitorId(array $data): string
    {
        $visitorId = trim((string) ($data['visitorId'] ?? ''));

        if ($visitorId === '' || mb_strlen($visitorId) > 64) {
            throw new ApiException(422, 'VALIDATION_ERROR', 'visitorId is required (max 64 characters)');
        }

        return $visitorId;
    }

    private function assertMessageText(mixed $raw): string
    {
        $limit = (int) config('lumex.communication.chat.max_message_length', 2000);
        $trimmed = trim((string) $raw);

        if ($trimmed === '') {
            throw new ApiException(400, 'EMPTY_MESSAGE', 'Message text cannot be empty');
        }

        if (mb_strlen($trimmed) > $limit) {
            throw new ApiException(400, 'MESSAGE_TOO_LONG', "Message cannot exceed {$limit} characters");
        }

        $clean = PlainText::sanitize($trimmed, $limit);

        if ($clean === '') {
            throw new ApiException(400, 'EMPTY_MESSAGE', 'Message text cannot be empty');
        }

        return $clean;
    }

    /**
     * checkChatRateLimit(prev, now, 10, 60s), server-side. The cache store makes the
     * window hold across devices and deploys, which a browser-local array never could.
     */
    private function hitRateLimiter(string $visitorId): void
    {
        /** @var array{max: int, window_seconds: int} $cfg */
        $cfg = (array) config('lumex.communication.chat.rate_limit', ['max' => 10, 'window_seconds' => 60]);
        $max = max(1, (int) ($cfg['max'] ?? 10));
        $window = max(1, (int) ($cfg['window_seconds'] ?? 60));
        $key = 'lumex-chat:'.$visitorId;

        if (RateLimiter::tooManyAttempts($key, $max)) {
            $seconds = max(1, RateLimiter::availableIn($key));

            throw new ApiException(
                429,
                'RATE_LIMITED',
                "Rate limit exceeded. Try again in {$seconds}s",
                ['retryAfterSeconds' => $seconds],
            );
        }

        RateLimiter::hit($key, $window);
    }

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function record(ChatConversation $conversation, array $attributes): ChatMessage
    {
        /** @var ChatSenderRole $role */
        $role = $attributes['sender_role'];

        $message = ChatMessage::query()->create([
            'conversation_id' => $conversation->id,
            'sender_role' => $role->value,
            'sender_name' => mb_substr((string) $attributes['sender_name'], 0, 160),
            'sender_user_id' => $attributes['sender_user_id'] ?? null,
            'text' => $attributes['text'],
            'created_at' => $attributes['created_at'],
        ]);

        return $message;
    }

    /**
     * needsAutoReply in sendVisitorChatMessage: a first contact and a reopened thread
     * always answer, otherwise only when the last acknowledgement has aged out of the
     * cooldown window. Compared as timestamps rather than diffInMinutes() because that
     * helper is signed by default in Carbon 3, and a negative interval would silence
     * the acknowledgement forever.
     */
    private function shouldAutoReply(ChatConversation $conversation, Carbon $now, bool $wasClosed): bool
    {
        if ($wasClosed) {
            return true;
        }

        // A thread with no acknowledgement in it is a first contact, which is the same
        // answer whether or not the transcript already has the visitor's message in it.
        /** @var ChatMessage|null $lastSystem */
        $lastSystem = ChatMessage::query()
            ->where('conversation_id', $conversation->id)
            ->where('sender_role', ChatSenderRole::System->value)
            ->latest('created_at')
            ->first();

        if ($lastSystem === null) {
            return true;
        }

        $cooldown = (int) config('lumex.communication.chat.auto_reply_cooldown_minutes', 30);

        return $lastSystem->created_at->lt($now->copy()->subMinutes($cooldown));
    }

    /** One mutation, two envelopes: the participants and the staff inbox. */
    private function broadcast(
        ChatConversation $conversation,
        ChatMessage $message,
        ?User $actor,
        array $unread,
        bool $reopen = false,
    ): void {
        $payload = [
            'conversationId' => (string) $conversation->uuid,
            'visitorId' => (string) $conversation->visitor_id,
            'message' => ChatConversationResource::message($message, $conversation),
        ] + $unread;

        if ($conversation->user_id !== null) {
            $payload['userId'] = (string) $conversation->user_id;
        }

        ChatEvent::dispatch(
            broadcastType: 'chat.message',
            conversationUuid: (string) $conversation->uuid,
            payload: $payload,
            actor: $actor,
            audit: AuditEvent::ChatMessageSent,
            targetId: (string) $conversation->uuid,
            auditMeta: [
                'senderRole' => $message->sender_role->value,
                'visitorName' => $conversation->visitor_name,
                'reopened' => $reopen,
            ],
        );

        ChatEvent::dispatch(
            broadcastType: 'chat.message',
            conversationUuid: (string) $conversation->uuid,
            payload: $payload,
            forAdminInbox: true,
            actor: $actor,
        );
    }

    /**
     * `chat.read` is the closest thing the fixed client vocabulary has to "this
     * thread changed, refetch it" (services/realtime/RealtimeClient.ts invalidates
     * the inbox, the thread and the widget on it), so read receipts and staff-side
     * metadata edits both ride it.
     */
    private function broadcastRead(ChatConversation $conversation, string $readerRole, bool $audit = false): void
    {
        $payload = [
            'conversationId' => (string) $conversation->uuid,
            'visitorId' => (string) $conversation->visitor_id,
            'readerRole' => $readerRole,
            'readAt' => Carbon::now()->toIso8601String(),
        ];

        ChatEvent::dispatch(
            broadcastType: 'chat.read',
            conversationUuid: (string) $conversation->uuid,
            payload: $payload,
            actor: null,
            audit: $audit ? AuditEvent::ChatConversationRead : null,
            targetId: (string) $conversation->uuid,
            auditMeta: $audit ? ['visitorName' => $conversation->visitor_name] : [],
        );

        if ($readerRole === 'visitor') {
            ChatEvent::dispatch(
                broadcastType: 'chat.read',
                conversationUuid: (string) $conversation->uuid,
                payload: $payload,
                forAdminInbox: true,
            );
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function messages(ChatConversation $conversation): array
    {
        return $conversation->messages()->get()
            ->map(fn (ChatMessage $m): array => ChatConversationResource::message($m, $conversation))
            ->all();
    }

    /**
     * @return array{conversation: array<string, mixed>, messages: list<array<string, mixed>>, withinWorkingHours: bool}
     */
    private function visitorPayload(ChatConversation $conversation): array
    {
        return [
            'conversation' => ChatConversationResource::forVisitor($conversation),
            'messages' => $this->messages($conversation),
            'withinWorkingHours' => $this->workingHours->isWithin(),
        ];
    }

    private function locale(array $data): string
    {
        $locale = mb_strtolower(trim((string) ($data['locale'] ?? '')));
        $allowed = (array) config('lumex.locales', ['hy', 'ru']);

        return in_array($locale, $allowed, true) ? $locale : (string) config('lumex.default_locale', 'hy');
    }

    private function previewLength(): int
    {
        return max(20, (int) config('lumex.communication.chat.preview_length', 120));
    }

    private function maxLength(): int
    {
        return (int) config('lumex.communication.chat.max_message_length', 2000);
    }

    /** The store's own name, from the published CMS record when there is one. */
    private function brandName(string $locale): string
    {
        /** @var ContentRecord|null $record */
        $record = ContentRecord::query()->effective()->where('key', 'site-info')->first();

        /** @var array<string, mixed> $data */
        $data = is_array($record?->data) ? (array) $record->data : [];
        $names = is_array($data['brandName'] ?? null) ? $data['brandName'] : [];

        foreach ([$locale, 'hy', 'ru'] as $candidate) {
            $value = trim((string) ($names[$candidate] ?? ''));

            if ($value !== '') {
                return $value;
            }
        }

        return (string) config('app.name', 'LUMEX');
    }

    /** buildAutoReplyText() in mockApiCommunication.ts, verbatim. */
    private function autoReplyText(string $locale): string
    {
        if ($this->workingHours->isWithin()) {
            return $locale === 'ru'
                ? 'Спасибо за обращение! Оператор ответит вам в ближайшее время.'
                : 'Շնորհակալություն դիմելու համար։ Օպերատորը կպատասխանի Ձեզ ամենակարճ ժամկետում։';
        }

        return $locale === 'ru'
            ? 'Сейчас нерабочее время. Мы ответим вам на следующий рабочий день, либо вы можете написать нам в Telegram / Viber / WhatsApp.'
            : 'Այժմ ոչ աշխատանքային ժամ է։ Կպատասխանենք հաջորդ աշխատանքային օրը, կամ կարող եք գրել մեզ Telegram / Viber / WhatsApp-ով։';
    }
}
