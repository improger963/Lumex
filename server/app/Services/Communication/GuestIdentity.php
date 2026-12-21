<?php

namespace App\Services\Communication;

use App\Models\ChatConversation;
use App\Models\InAppNotification;
use App\Models\Order;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * Who may be bound to a guest identity (audit F08, second pass — D10).
 *
 * `GuestAccess` is the bell's only guest credential, so the moment it is issued
 * decides who can read a guest's notification bucket. The identity it carries is
 * a `visitorId` — a string the caller supplies in the request body — and a
 * caller is never trusted to prove ownership of it: knowing a visitor id is
 * knowing an identifier, not holding a credential. That is the same rule
 * `ChatAccess` already applies to transcripts, and the bell has to obey it too:
 * a claimed visitor id must never be turned into a server-issued credential.
 *
 * The server therefore issues the binding only when it is establishing the
 * identity for THIS browser:
 *
 *  1. the browser already holds the binding for this identity (sliding the
 *     expiry of a binding we own);
 *  2. the identity is not known to the server yet — the first use establishes it,
 *     and the binding that comes with it is the proof from then on;
 *  3. the browser holds the `ChatAccess` binding of the identity's FIRST support
 *     thread — the thread the identity was created with.
 *
 * Anything else is a claim on somebody else's identity and is refused. The
 * transcript stays closed (ChatAccess) and the bell bucket stays closed, because
 * a claimed visitor id never becomes a credential. The refusal is logged, never
 * hidden behind a fake success.
 */
final class GuestIdentity
{
    public function __construct(
        private readonly GuestAccess $access,
        private readonly ChatAccess $chat,
    ) {}

    /** The visitor identity this browser is bound to, or null. */
    public function boundVisitorId(Request $request): ?string
    {
        return $this->access->boundVisitorId($request);
    }

    /**
     * May this browser be bound to this visitor identity?
     *
     * Call this BEFORE the identity is persisted anywhere by the current
     * request: a record the request itself creates must not vouch for itself.
     */
    public function mayBind(Request $request, string $visitorId): bool
    {
        $clean = trim($visitorId);

        if ($clean === '') {
            return false;
        }

        // Already ours: re-binding only slides the expiry.
        if ($this->access->boundVisitorId($request) === $clean) {
            return true;
        }

        // Unknown to the server: this request is establishing the identity.
        if (! $this->isEstablished($clean)) {
            return true;
        }

        return $this->ownsFirstThread($request, $clean);
    }

    /**
     * Issue the binding when the decision allows it. Returns whether it was
     * issued.
     */
    public function apply(Request $request, string $visitorId, bool $allowed): bool
    {
        if (! $allowed) {
            Log::warning('guest identity binding refused', [
                'visitor_id' => trim($visitorId),
                'reason' => 'the identity is bound to another browser',
            ]);

            return false;
        }

        $this->access->bind($visitorId);

        return true;
    }

    /**
     * The visitor identity a guest order may carry: the one this browser is
     * already bound to, else the claimed one when the server may establish it
     * here. Null means the order carries no guest identity at all — a claimed id
     * that belongs to another browser is not written onto the order, so it cannot
     * become somebody else's bell bucket either.
     */
    public function effectiveVisitorId(Request $request, ?string $claimed): ?string
    {
        $bound = trim((string) $this->access->boundVisitorId($request));

        if ($bound !== '') {
            return $bound;
        }

        $clean = trim((string) $claimed);

        if ($clean === '') {
            return null;
        }

        return $this->mayBind($request, $clean) ? $clean : null;
    }

    /**
     * Is this visitor identity already known to the server? The three places
     * that can hold one are exactly the places that can put a bell entry into
     * that identity's bucket: a support thread, a guest order, and a bell entry
     * itself.
     */
    private function isEstablished(string $visitorId): bool
    {
        return ChatConversation::query()->where('visitor_id', $visitorId)->exists()
            || InAppNotification::query()->where('visitor_id', $visitorId)->exists()
            || Order::query()
                ->where('visitor_id', $visitorId)
                ->whereNull('user_id')
                ->exists();
    }

    /**
     * Does this browser hold the binding of the identity's FIRST support thread?
     * The first thread is the one the identity was created with; a later thread
     * opened under the same visitor id is what a browser that merely claimed the
     * id gets, and it must not pass for ownership.
     */
    private function ownsFirstThread(Request $request, string $visitorId): bool
    {
        $uuid = $this->chat->boundConversationId($request);

        if ($uuid === null) {
            return false;
        }

        $bound = ChatConversation::query()->where('uuid', $uuid)->first();

        if ($bound === null || (string) $bound->visitor_id !== $visitorId) {
            return false;
        }

        $first = ChatConversation::query()
            ->where('visitor_id', $visitorId)
            ->orderBy('id')
            ->first();

        return $first !== null && (int) $first->id === (int) $bound->id;
    }
}