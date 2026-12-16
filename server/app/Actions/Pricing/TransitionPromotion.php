<?php

namespace App\Actions\Pricing;

use App\Actions\Pricing\Concerns\RecordsPricingMutation;
use App\Enums\AuditEvent;
use App\Enums\PromotionStatus;
use App\Exceptions\ApiException;
use App\Models\Promotion;
use App\Models\User;
use App\Services\Pricing\PricingRevision;
use Illuminate\Http\Request;

/**
 * Explicit promotion lifecycle transitions (Backend V5 §17 / §29).
 *
 * Status changes go through this Action only — there is no generic
 * "set status" endpoint, so every jump is validated against the machine:
 * schedule requires a future window, activate requires a live-or-imminent
 * window and content, archive is terminal. The stored status remains operator
 * intent; the window still decides the effective state at price time (§17),
 * which is why expiring is deliberately NOT an action here.
 */
final class TransitionPromotion
{
    use RecordsPricingMutation;

    /** action verb => allowed source statuses (§29 "explicit lifecycle"). */
    private const TRANSITIONS = [
        'schedule' => [PromotionStatus::Draft, PromotionStatus::Paused],
        'activate' => [PromotionStatus::Draft, PromotionStatus::Scheduled, PromotionStatus::Paused],
        'pause' => [PromotionStatus::Active, PromotionStatus::Scheduled],
        'archive' => [PromotionStatus::Draft, PromotionStatus::Scheduled, PromotionStatus::Active, PromotionStatus::Paused, PromotionStatus::Expired],
    ];

    public function __construct(private readonly Request $request) {}

    public function handle(User $actor, Promotion $promotion, string $action, mixed $expectedVersion = null): Promotion
    {
        $from = $promotion->status;

        $allowed = self::TRANSITIONS[$action] ?? throw new ApiException(422, 'ACTION_INVALID', __('promotions.errors.ACTION_INVALID'));

        if ($from === PromotionStatus::Archived) {
            throw new ApiException(422, 'ALREADY_ARCHIVED', __('promotions.errors.ALREADY_ARCHIVED'));
        }

        if (! in_array($from, $allowed, true)) {
            throw new ApiException(422, 'TRANSITION_INVALID', __('promotions.errors.TRANSITION_INVALID'));
        }

        $now = new \DateTimeImmutable;

        match ($action) {
            'schedule' => $this->assertScheduledWindow($promotion, $now),
            'activate' => $this->assertActivatable($promotion, $now),
            default => null,
        };

        $this->guardVersion((int) $promotion->version, $expectedVersion);

        $to = match ($action) {
            'schedule' => PromotionStatus::Scheduled,
            'activate' => PromotionStatus::Active,
            'pause' => PromotionStatus::Paused,
            'archive' => PromotionStatus::Archived,
        };

        $promotion->forceFill(['status' => $to, 'updated_by' => $actor->id])->save();

        if ($to === PromotionStatus::Active) {
            $promotion->forceFill(['activated_at' => $promotion->activated_at ?? now()])->save();
        }

        if ($to === PromotionStatus::Paused) {
            $promotion->forceFill(['paused_at' => now()])->save();
        }

        if ($to === PromotionStatus::Archived) {
            $promotion->forceFill(['archived_at' => now()])->save();
        }

        $this->bumpVersion($promotion);
        $promotion->refresh();

        // Any activation change alters effective prices → quotes go stale (§24).
        PricingRevision::bump('global');

        $this->emit(
            $this->request,
            AuditEvent::PromotionTransitioned,
            'promotion.transitioned',
            'promotion',
            (string) $promotion->id,
            [(string) $promotion->id],
            $actor,
            hint: ['from' => $from->value, 'to' => $to->value],
            changedFields: ['status'],
            auditMeta: ['reference' => $promotion->reference, 'from' => $from->value, 'to' => $to->value, 'action' => $action],
            version: (int) $promotion->version,
            invalidates: ['promotions', 'quotes'],
        );

        return $promotion;
    }

    private function assertScheduledWindow(Promotion $promotion, \DateTimeImmutable $now): void
    {
        if ($promotion->starts_at === null || $promotion->ends_at === null) {
            throw new ApiException(422, 'WINDOW_REQUIRED', __('promotions.errors.WINDOW_REQUIRED'));
        }

        if ($promotion->ends_at <= $now) {
            throw new ApiException(422, 'WINDOW_EXPIRED', __('promotions.errors.WINDOW_EXPIRED'));
        }
    }

    private function assertActivatable(Promotion $promotion, \DateTimeImmutable $now): void
    {
        $this->assertScheduledWindow($promotion, $now);

        // §12: an unpublished campaign must at least carry one benefit and one
        // target — the engine treats rule-less rows as inert, so refuse loudly.
        if ($promotion->benefits()->doesntExist() || $promotion->targets()->doesntExist()) {
            throw new ApiException(422, 'RULES_INCOMPLETE', __('promotions.errors.RULES_INCOMPLETE'));
        }
    }
}
