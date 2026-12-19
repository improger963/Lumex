<?php

namespace App\Services\Communication;

use App\Enums\InAppNotificationType;
use App\Events\NotificationEvent;
use App\Exceptions\ApiException;
use App\Http\Resources\InAppNotificationResource;
use App\Models\InAppNotification;
use App\Models\User;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

/**
 * The in-app notification bell (V9 §3) — both halves of it.
 *
 * One write entry point, `push()`: it persists the entry and then broadcasts it. That
 * order is the whole design — the bell is durable storage first and a realtime
 * optimization second, so a Reverb outage costs a customer a live update and never
 * a notification. (Whether an EMAIL or SMS actually left the building is recorded
 * separately in OutboxMessage, and an entry here does not imply either.)
 *
 * The read half is ownership, not authorization: `identity()` rebuilds the
 * claim keys from the only credentials the server trusts — the Sanctum session
 * and the encrypted guest cookie (audit F08) — and every query is filtered by
 * them. A caller-supplied `email` or `visitorId` parameter is never consulted:
 * claiming a string is not proof of it. The account email bucket only opens
 * for a signed-in session (the email is the account's own, verified at auth
 * time); a guest's visitor bucket opens only through a GuestAccess cookie the
 * server issued when the guest identity was genuinely established.
 */
final class NotificationCenter
{
    /**
     * @param  array{hy: string, ru: string}  $title
     * @param  array{hy: string, ru: string}  $body
     * @param  array{userId?: int|string|null, email?: string|null, visitorId?: string|null, linkUrl: string, relatedEntityId?: string|null, relatedEntityType?: string|null, read?: bool, actor?: User|null, forAdmin?: bool}  $options
     */
    public function push(
        InAppNotificationType $type,
        array $title,
        array $body,
        array $options,
    ): InAppNotification {
        $linkUrl = (string) ($options['linkUrl'] ?? '');
        $userId = isset($options['userId']) && $options['userId'] !== null && $options['userId'] !== ''
            ? (int) $options['userId']
            : null;
        $email = self::cleanEmail($options['email'] ?? null);
        $visitorId = self::clean($options['visitorId'] ?? null, 64);

        // No recipient, no notification: an entry nobody can claim is not a
        // delivery, it is junk in a table the bell has to scan.
        if ($userId === null && $email === null && $visitorId === null) {
            throw new \InvalidArgumentException('An in-app notification needs a user id, email or visitor id.');
        }

        $notification = InAppNotification::query()->create([
            'user_id' => $userId,
            'recipient_email' => $email,
            'visitor_id' => $visitorId,
            'type' => $type->value,
            'title' => self::pair($title),
            'body' => self::pair($body),
            'link_url' => mb_substr($linkUrl !== '' ? $linkUrl : '/', 0, 300),
            'related_entity_type' => self::clean($options['relatedEntityType'] ?? null, 30),
            'related_entity_id' => self::clean($options['relatedEntityId'] ?? null, 64),
            'read' => (bool) ($options['read'] ?? false),
        ]);

        NotificationEvent::dispatch(
            payload: ['notification' => InAppNotificationResource::wire($notification)],
            recipientUserId: $userId,
            forAdmin: (bool) ($options['forAdmin'] ?? false),
            actor: $options['actor'] ?? null,
        );

        return $notification;
    }

    /**
     * Who is asking, rebuilt from server-verified credentials only (audit F08).
     * `$boundVisitorId` comes from GuestAccess::boundVisitorId() — the encrypted
     * cookie issued at guest-order placement or support-thread open, never from
     * request input. An empty identity is legal: the bell answers with nothing
     * rather than a 401, because the widget polls before anyone has signed in.
     *
     * @return array{userId: int|null, email: string|null, visitorId: string|null}
     */
    public function identity(?Authenticatable $user, ?string $boundVisitorId = null): array
    {
        $account = $user instanceof User ? $user : null;

        return [
            'userId' => $account?->id,
            'email' => $account !== null ? mb_strtolower(trim((string) $account->email)) : null,
            'visitorId' => self::clean($boundVisitorId, 64),
        ];
    }

    /**
     * @param  array{userId: int|null, email: string|null, visitorId: string|null}  $identity
     * @return Builder<InAppNotification>
     */
    public function query(array $identity): Builder
    {
        return InAppNotification::query()
            ->where(fn (Builder $inner) => $inner
                ->when($identity['userId'] !== null, fn (Builder $q) => $q->orWhere('user_id', $identity['userId']))
                ->when($identity['email'] !== null, fn (Builder $q) => $q->orWhere('recipient_email', $identity['email']))
                ->when($identity['visitorId'] !== null, fn (Builder $q) => $q->orWhere('visitor_id', $identity['visitorId'])))
            ->orderByDesc('created_at')
            ->orderByDesc('id');
    }

    /**
     * The bell payload: entries newest-first, plus the unread count the badge shows.
     *
     * @param  array{userId: int|null, email: string|null, visitorId: string|null}  $identity
     * @return Collection<int, InAppNotification>
     */
    public function listFor(array $identity): Collection
    {
        if ($identity['userId'] === null && $identity['email'] === null && $identity['visitorId'] === null) {
            return new Collection;
        }

        return $this->query($identity)->limit(InAppNotification::PER_PAGE)->get();
    }

    /**
     * @param  array{userId: int|null, email: string|null, visitorId: string|null}  $identity
     */
    public function unreadCount(array $identity): int
    {
        if ($identity['userId'] === null && $identity['email'] === null && $identity['visitorId'] === null) {
            return 0;
        }

        return (int) $this->query($identity)->where('read', false)->count();
    }

    /**
     * Mark one entry read. Ownership is re-checked against the row, because route model
     * binding proved the uuid exists and nothing else; 404 first, then 403, exactly as
     * markInAppNotificationRead() orders it.
     *
     * @param  array{userId: int|null, email: string|null, visitorId: string|null}  $identity
     */
    public function markRead(InAppNotification $notification, array $identity): InAppNotification
    {
        if (! $notification->ownedBy($identity)) {
            throw new ApiException(
                statusCode: 403,
                errorCode: 'FORBIDDEN',
                message: 'Notification access denied',
            );
        }

        if (! (bool) $notification->read) {
            $notification->forceFill(['read' => true, 'read_at' => now()])->save();
        }

        return $notification->refresh();
    }

    /**
     * @param  array{userId: int|null, email: string|null, visitorId: string|null}  $identity
     */
    public function markAllRead(array $identity): int
    {
        if ($identity['userId'] === null && $identity['email'] === null && $identity['visitorId'] === null) {
            return 0;
        }

        return (int) $this->query($identity)
            ->where('read', false)
            ->update(['read' => true, 'read_at' => now()]);
    }

    /**
     * Both locales or neither: a half-translated bell entry renders as a blank
     * line in the other language, so an empty side falls back to the sibling
     * rather than silently disappearing.
     *
     * @param  array{hy: string, ru: string}  $value
     * @return array{hy: string, ru: string}
     */
    private static function pair(array $value): array
    {
        $hy = trim((string) ($value['hy'] ?? ''));
        $ru = trim((string) ($value['ru'] ?? ''));

        if ($hy === '' && $ru === '') {
            return ['hy' => '', 'ru' => ''];
        }

        return ['hy' => $hy !== '' ? $hy : $ru, 'ru' => $ru !== '' ? $ru : $hy];
    }

    private static function cleanEmail(?string $email): ?string
    {
        $clean = mb_strtolower(trim((string) $email));

        return $clean !== '' ? mb_substr($clean, 0, 190) : null;
    }

    private static function clean(?string $value, int $limit): ?string
    {
        $clean = trim((string) $value);

        return $clean !== '' ? mb_substr($clean, 0, $limit) : null;
    }
}
