<?php

namespace App\Http\Requests;

use App\Enums\PromotionStatus;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Configure a daily offer (Backend V5 §20 / §29).
 *
 * A daily offer is a flagged unified promotion, so its editor carries exactly
 * one sellable target and one line benefit (sale price XOR percent) with a
 * forward-looking window — all enforced by UpsertDailyOffer. The rules pre-shape
 * the wire; `title`/`description` are single-locale strings (the CMS copies the
 * rest) and the window/length/overlap authority stays in the Action (§20 "no
 * auto-renew, no fake countdown").
 */
final class UpsertDailyOfferRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        // Daily offers surface on the merchandising screen but are priced by the
        // unified engine, so either grant unlocks authoring (§20) — matching
        // PromotionPolicy; the controller still runs the per-model authorize().
        return $user !== null
            && ($user->canPermission('content.merchandising') || $user->canPermission('discounts'));
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $isCreate = $this->route('dailyOffer') === null;

        return [
            'sellableType' => [$isCreate ? 'required' : 'sometimes', 'string', 'in:product,variant'],
            'sellableId' => [$isCreate ? 'required' : 'sometimes', 'integer', 'min:1'],
            'startsAt' => [$isCreate ? 'required' : 'sometimes', 'date'],
            'endsAt' => [$isCreate ? 'required' : 'sometimes', 'date', 'after:startsAt'],
            'salePrice' => ['nullable', 'numeric', 'gt:0'],
            'percent' => ['nullable', 'integer', 'min:1', 'max:99'],
            'title' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:180'],
            'description' => [$isCreate ? 'required' : 'sometimes', 'string', 'max:2000'],
            'locale' => ['sometimes', 'string', 'max:5'],
            'status' => ['sometimes', 'string', 'in:'.implode(',', [PromotionStatus::Draft->value, PromotionStatus::Active->value, PromotionStatus::Scheduled->value])],
            'priority' => ['sometimes', 'integer', 'min:1', 'max:1000'],
            'exclusive' => ['sometimes', 'boolean'],
            'displayPriority' => ['sometimes', 'integer', 'min:1', 'max:1000'],
            'mediaRef' => ['nullable', 'string', 'max:255'],
            'internalNotes' => ['nullable', 'string', 'max:4000'],
            'expectedVersion' => ['sometimes', 'integer', 'min:1'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        $v = $this->validated();
        $out = [];

        $map = [
            'sellableType' => 'sellable_type',
            'sellableId' => 'sellable_id',
            'startsAt' => 'starts_at',
            'endsAt' => 'ends_at',
            'salePrice' => 'sale_price',
            'percent' => 'percent',
            'title' => 'title',
            'description' => 'description',
            'locale' => 'locale',
            'status' => 'status',
            'priority' => 'priority',
            'displayPriority' => 'display_priority',
            'mediaRef' => 'media_ref',
            'internalNotes' => 'internal_notes',
            'expectedVersion' => 'expected_version',
        ];

        foreach ($map as $wire => $domain) {
            if (array_key_exists($wire, $v)) {
                $out[$domain] = $v[$wire];
            }
        }

        if (array_key_exists('exclusive', $v)) {
            $out['is_exclusive'] = (bool) $v['exclusive'];
        }

        return $out;
    }
}
