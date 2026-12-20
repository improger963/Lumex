<?php

namespace App\Services\Telegram;

use App\Enums\AccountStatus;
use App\Enums\TelegramEventType;
use App\Models\TelegramBinding;
use App\Support\RbacResolver;
use Illuminate\Database\Eloquent\Builder;

/**
 * Recipient selection for staff Telegram notifications (Telegram Business
 * Notification Center §4).
 *
 * A binding is selected for an event only when ALL of the following hold —
 * and the same set is re-checked at DELIVERY time, not just at enqueue time,
 * because "blocked or deactivated staff must stop receiving protected
 * notifications" means the moment of sending, not the moment of the event:
 *
 *  1. the installation is live (env credentials + runtime kill switch on);
 *  2. the event's category is enabled at installation level AND on the binding;
 *  3. the binding is `active` (revoked chats never receive);
 *  4. the bound user's account is `active` and not blocked;
 *  5. the bound user still holds the event's capability (§4 RBAC enforcement —
 *     the capability map lives on {@see TelegramEventType::capability()}).
 *
 * Selection never trusts a cached permission set without the resolver, and
 * never delivers to a user whose role changed since the event fired.
 */
final class Recipients
{
    public function __construct(
        private readonly SettingsService $settings,
        private readonly RbacResolver $rbac,
    ) {}

    /**
     * Eligible bindings for one event type right now.
     *
     * @return list<TelegramBinding>
     */
    public function forEvent(TelegramEventType $type): array
    {
        if (! $this->settings->isLive()) {
            return [];
        }

        return TelegramBinding::query()
            ->active()
            ->with('user:id,status,name,email')
            ->get()
            ->filter(fn (TelegramBinding $binding): bool => $this->eligible($binding, $type))
            ->values()
            ->all();
    }

    /**
     * The full gate for one binding + event — used both at selection and again
     * at delivery ({@see Transport}), so the two can never drift.
     */
    public function eligible(TelegramBinding $binding, TelegramEventType $type): bool
    {
        if (! $this->settings->isLive()) {
            return false;
        }

        $category = $type->category()->value;

        if (! $this->settings->current()->allowsCategory($category) || ! $binding->allowsCategory($category)) {
            return false;
        }

        $user = $binding->user;

        if ($user === null || $binding->status !== TelegramBinding::STATUS_ACTIVE) {
            return false;
        }

        // Stale-binding guard: linked through an older bot identity = not
        // eligible, at selection time AND at delivery time (same gate).
        $botId = TelegramConfig::resolve()['botId'];

        if ($botId !== null && $binding->bot_id !== null && (int) $binding->bot_id !== (int) $botId) {
            return false;
        }

        if ($user->status !== AccountStatus::Active || $user->isBlocked()) {
            return false;
        }

        $capability = $type->capability();

        // null capability = any active staff account with a live binding (only
        // the daily summary). Every other event requires the capability.
        return $capability === null || $this->rbac->check($user, $capability);
    }

    /**
     * Whether the binding's owner may still receive a SPECIFIC event — the
     * delivery-time re-check used by {@see Transport} before sending.
     */
    public function stillEligible(TelegramBinding $binding, TelegramEventType $type): bool
    {
        $binding->loadMissing('user');

        return $this->eligible($binding, $type);
    }

    /**
     * Admin listing filter: all bindings with their owner, for the
     * "connected staff accounts" screen.
     *
     * @return Builder<TelegramBinding>
     */
    public function query(): Builder
    {
        return TelegramBinding::query()->with('user:id,name,email,status')->orderByDesc('id');
    }
}
