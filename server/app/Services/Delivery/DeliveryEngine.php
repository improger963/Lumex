<?php

namespace App\Services\Delivery;

use App\Models\CheckoutSession;
use App\Models\DeliveryHoliday;
use App\Models\DeliveryMethod;
use App\Models\DeliveryQuote;
use App\Models\DeliveryRate;
use App\Models\DeliveryZone;
use App\Models\Order;
use App\Models\PickupLocation;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;

/**
 * V7 Centralized Delivery Engine (§18-§31).
 *
 * One authoritative engine: eligibility, method selection, deterministic zones,
 * explicit tariffs, calendar, pickup availability and quotations (§18).
 * No delivery prices, geographic coverage or schedules are invented (§18);
 * everything is admin-configured. Missing measurements yield an explicit
 * unavailable/manual-quotation state, never a fabricated number (§21).
 */
class DeliveryEngine
{
    /**
     * Eligible delivery methods for an order (§19).
     * Unconfigured/disabled methods stay hidden (§19).
     *
     * @return Collection<int, DeliveryMethod>
     */
    public function eligibleMethods(Order $order): Collection
    {
        return DeliveryMethod::query()
            ->where('is_active', true)
            ->orderBy('display_order')
            ->get()
            ->filter(fn (DeliveryMethod $method) => $this->methodAcceptsOrder($method, $order))
            ->values();
    }

    /**
     * Zones for a method, ordered by deterministic precedence (§20).
     *
     * @return Collection<int, DeliveryZone>
     */
    public function getZones(DeliveryMethod $method): Collection
    {
        return $method->zones()
            ->where('is_active', true)
            ->orderBy('priority')
            ->get();
    }

    /**
     * Deterministic zone match for an address (§20).
     * Lower priority number wins; the most specific configured zone matches.
     */
    public function matchZone(DeliveryMethod $method, array $address): ?DeliveryZone
    {
        return $this->getZones($method)
            ->filter(fn (DeliveryZone $zone) => $this->zoneCovers($zone, $address))
            ->sortBy('priority')
            ->first();
    }

    /**
     * Quote the delivery fee for a method/address/order (§21).
     * Returns an explicit unavailable state when no rate is configured —
     * fees are never inferred (§21).
     *
     * @return array{available: bool, fee_minor: int, free_by_threshold: bool, free_by_benefit: bool, reason: ?string}
     */
    public function quoteFee(DeliveryMethod $method, ?DeliveryZone $zone, int $orderTotalMinor): array
    {
        if (! $this->methodAcceptsOrder($method, null, $orderTotalMinor)) {
            return ['available' => false, 'fee_minor' => 0, 'free_by_threshold' => false, 'free_by_benefit' => false, 'reason' => 'method_not_eligible'];
        }

        $rate = $this->findApplicableRate($method, $zone, $orderTotalMinor);

        if ($rate === null) {
            return ['available' => false, 'fee_minor' => 0, 'free_by_threshold' => false, 'free_by_benefit' => false, 'reason' => 'no_rate_configured'];
        }

        // Free-above threshold zeroes the fee (§21).
        if ($rate->free_above_minor !== null && $orderTotalMinor >= $rate->free_above_minor) {
            return [
                'available' => true,
                'fee_minor' => 0,
                'free_by_threshold' => true,
                'free_by_benefit' => false,
                'reason' => null,
            ];
        }

        $fee = (int) ($rate->amount_minor ?? 0);

        return [
            'available' => true,
            'fee_minor' => $fee,
            'free_by_threshold' => false,
            'free_by_benefit' => $fee === 0,
            'reason' => null,
        ];
    }

    /**
     * Eligibility check for placing with a method (§19/§23).
     *
     * @return array{eligible: bool, reason: ?string}
     */
    public function validateEligibility(DeliveryMethod $method, int $orderTotalMinor): array
    {
        if (! $method->is_active) {
            return ['eligible' => false, 'reason' => 'method_inactive'];
        }

        if ($method->min_order_minor !== null && $orderTotalMinor < $method->min_order_minor) {
            return ['eligible' => false, 'reason' => 'minimum_order_not_met'];
        }

        return ['eligible' => true, 'reason' => null];
    }

    /**
     * Estimated delivery window (§22). Estimates only — never presented as
     * guaranteed (§22). No holidays are invented; only configured ones apply.
     *
     * @return array{promised_min_date: ?Carbon, promised_max_date: ?Carbon, promised_mode: string, reason: ?string}
     */
    public function quoteWindow(DeliveryMethod $method, ?Carbon $from = null): array
    {
        $schedule = $method->schedules()->where('is_active', true)->latest('id')->first();

        if ($schedule === null) {
            return ['promised_min_date' => null, 'promised_max_date' => null, 'promised_mode' => 'unavailable', 'reason' => 'no_schedule_configured'];
        }

        $tz = config('lumex.business_timezone', 'Asia/Yerevan');
        $start = ($from ?? Carbon::now($tz))->copy();

        // Warehouse preparation lead time (§22).
        if ($schedule->preparation_lead_hours !== null) {
            $start->addHours($schedule->preparation_lead_hours);
        }

        // Method lead time (§22).
        if ($method->lead_time_days !== null) {
            $start->addDays($method->lead_time_days);
        }

        // Cutoff time: orders after the local cutoff roll to the next day (§22).
        if ($schedule->cutoff_time !== null) {
            $cutoff = Carbon::createFromFormat('H:i:s', $schedule->cutoff_time, $tz);
            $nowLocal = Carbon::now($tz);
            if ($nowLocal->gt($cutoff)) {
                $start->addDay();
            }
        }

        // Skip non-working days and configured holidays (§22).
        $workingDays = $schedule->working_days ?? [1, 2, 3, 4, 5];
        $holidays = $this->holidayDates($method);
        $guard = 0;
        while ((! in_array((int) $start->dayOfWeekIso, array_map('intval', $workingDays), true) || $holidays->contains($start->toDateString())) && $guard < 30) {
            $start->addDay();
            $guard++;
        }

        $max = $start->copy();
        if ($method->lead_time_days !== null && $method->lead_time_days > 0) {
            $max->addDays(max(0, (int) $method->lead_time_days - 1));
        }

        Log::debug('Delivery window estimated', [
            'method' => $method->code,
            'min' => $start->toDateString(),
            'max' => $max->toDateString(),
        ]);

        return [
            'promised_min_date' => $start,
            'promised_max_date' => $max,
            'promised_mode' => 'estimated', // never 'guaranteed' without an explicit contract (§22)
            'reason' => null,
        ];
    }

    /**
     * Configured holidays for a method (method-specific + global) (§22).
     *
     * @return Collection<int, string> dates as Y-m-d
     */
    public function holidayDates(DeliveryMethod $method): Collection
    {
        return DeliveryHoliday::query()
            ->where(function ($q) use ($method) {
                $q->whereNull('delivery_method_id')->orWhere('delivery_method_id', $method->id);
            })
            ->pluck('date')
            ->map(fn ($d) => $d instanceof Carbon ? $d->toDateString() : (string) $d)
            ->values();
    }

    /**
     * Active pickup locations (§25). Addresses are verified config only (§25).
     *
     * @return Collection<int, PickupLocation>
     */
    public function pickupLocations(): Collection
    {
        return PickupLocation::query()->where('is_active', true)->orderBy('name')->get();
    }

    /**
     * Persist an authoritative quotation (§23). Revision + expiry guard
     * checkout re-validation (§24). Frontend-submitted fees are never trusted.
     */
    public function createQuote(
        DeliveryMethod $method,
        ?DeliveryZone $zone,
        int $orderTotalMinor,
        ?CheckoutSession $session = null
    ): DeliveryQuote {
        $fee = $this->quoteFee($method, $zone, $orderTotalMinor);
        $window = $this->quoteWindow($method);

        return DeliveryQuote::create([
            'checkout_session_id' => $session?->id,
            'delivery_method_id' => $method->id,
            'delivery_zone_id' => $zone?->id,
            'fee_minor' => $fee['available'] ? $fee['fee_minor'] : 0,
            'free_by_threshold' => $fee['free_by_threshold'],
            'free_by_benefit' => $fee['free_by_benefit'],
            'promised_min_date' => $window['promised_min_date'],
            'promised_max_date' => $window['promised_max_date'],
            'promised_mode' => $window['promised_mode'],
            'restrictions' => $fee['reason'] !== null ? ['unavailable_reason' => $fee['reason']] : null,
            'revision' => 1,
            'expires_at' => now()->addHours((int) config('lumex.delivery.quote_ttl_hours', 24)),
        ]);
    }

    /**
     * Refresh an existing quote with a new revision (§23/§24). Material changes
     * are detected by the caller via revision comparison.
     */
    public function refreshQuote(DeliveryQuote $quote, ?DeliveryZone $zone, int $orderTotalMinor): DeliveryQuote
    {
        $method = $quote->method;
        $fee = $this->quoteFee($method, $zone, $orderTotalMinor);
        $window = $this->quoteWindow($method);

        $quote->update([
            'delivery_zone_id' => $zone?->id,
            'fee_minor' => $fee['available'] ? $fee['fee_minor'] : 0,
            'free_by_threshold' => $fee['free_by_threshold'],
            'free_by_benefit' => $fee['free_by_benefit'],
            'promised_min_date' => $window['promised_min_date'],
            'promised_max_date' => $window['promised_max_date'],
            'promised_mode' => $window['promised_mode'],
            'restrictions' => $fee['reason'] !== null ? ['unavailable_reason' => $fee['reason']] : null,
            'revision' => (int) $quote->revision + 1,
            'expires_at' => now()->addHours((int) config('lumex.delivery.quote_ttl_hours', 24)),
        ]);

        return $quote->fresh();
    }

    /**
     * Whether a method accepts an order total (min-order + method limits) (§19).
     */
    protected function methodAcceptsOrder(DeliveryMethod $method, ?Order $order = null, ?int $totalMinor = null): bool
    {
        $total = $totalMinor ?? ($order?->total_minor ?? 0);

        if (! $method->is_active) {
            return false;
        }

        if ($method->min_order_minor !== null && $total < $method->min_order_minor) {
            return false;
        }

        return true;
    }

    /**
     * Highest-precedence applicable rate for the method/zone/total (§21).
     */
    protected function findApplicableRate(DeliveryMethod $method, ?DeliveryZone $zone, int $orderTotalMinor): ?DeliveryRate
    {
        $rates = $method->rates()
            ->where('is_active', true)
            ->where(function ($q) use ($zone) {
                $q->whereNull('delivery_zone_id');
                if ($zone !== null) {
                    $q->orWhere('delivery_zone_id', $zone->id);
                }
            })
            ->orderBy('priority')
            ->get();

        foreach ($rates as $rate) {
            if ($this->rateApplies($rate, $orderTotalMinor)) {
                return $rate;
            }
        }

        return null;
    }

    /**
     * Whether a rate applies to the given order total (§21). Weight/dimension
     * tariffs require verified measurements; without them the rate does not
     * silently apply (§21).
     */
    protected function rateApplies(DeliveryRate $rate, int $orderTotalMinor): bool
    {
        return match ($rate->rate_type) {
            'fixed' => true,
            'order_value' => $rate->threshold_minor === null || $orderTotalMinor >= $rate->threshold_minor,
            'weight', 'dimension' => false, // measurements not supplied — explicit unavailable (§21)
            default => false,
        };
    }

    /**
     * Whether a zone covers the address (§20). Every configured level on the
     * zone must match the address; null zone levels are wildcards.
     */
    protected function zoneCovers(DeliveryZone $zone, array $address): bool
    {
        $checks = [
            'country' => $address['country'] ?? null,
            'region' => $address['region'] ?? null,
            'city' => $address['city'] ?? null,
            'locality' => $address['locality'] ?? null,
        ];

        foreach ($checks as $field => $value) {
            $configured = $zone->{$field};
            if ($configured === null || $configured === '') {
                continue; // wildcard
            }
            if ($value === null || mb_strtolower((string) $value) !== mb_strtolower((string) $configured)) {
                return false;
            }
        }

        return true;
    }
}
