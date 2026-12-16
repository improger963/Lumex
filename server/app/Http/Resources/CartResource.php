<?php

namespace App\Http\Resources;

use App\Http\Resources\Concerns\FormatsInventory;
use App\Http\Resources\Concerns\FormatsMoney;
use App\Models\Cart;
use App\Services\Pricing\QuoteResult;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * The authoritative cart view (Backend V6 §08/§09/§31). Consumes the
 * CartEngine::quote() payload — {cart, quote, lines, issues, availability} —
 * and renders every monetary figure from the FRESH server-side quotation, never
 * from the advisory quoted_* row cache. Guest tokens and user ids stay inside
 * the server (§36): nothing identifying is emitted here.
 *
 * @mixin array<string,mixed>
 */
final class CartResource extends JsonResource
{
    use FormatsInventory;
    use FormatsMoney;

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        /** @var array<string,mixed> $data */
        $data = $this->resource;
        /** @var Cart $cart */
        $cart = $data['cart'];
        /** @var QuoteResult|null $quote */
        $quote = $data['quote'];
        $availability = $data['availability'] ?? [];

        // Index the priced lines by sellable identity so each row renders with its
        // live commercial figures (§09) — the QuoteResult is the only price truth.
        $priced = [];
        foreach ($quote?->lines ?? [] as $ql) {
            $priced[$ql['sellable_type'].':'.$ql['sellable_id']] = $ql;
        }

        $lines = array_map(
            static fn (array $l): array => CartItemResource::make($l + ['quoted' => $priced[$l['type'].':'.$l['id']] ?? null])->resolve($request),
            $data['lines'] ?? [],
        );

        $tax = $quote?->tax ?? null;

        return [
            'id' => (string) $cart->uuid,
            'status' => $cart->status->value,
            'currency' => $cart->currency,
            'couponCode' => $cart->coupon_code,
            'items' => $lines,
            'itemCount' => count($lines),
            'quantity' => array_sum(array_map(static fn (array $l): float => (float) $l['quantity'], $lines)),
            'subtotal' => $quote !== null ? $this->major($quote->subtotalMinor) : 0.0,
            'discount' => $quote !== null ? $this->major($quote->discountMinor) : 0.0,
            'tax' => $tax !== null ? $this->major((int) $tax['tax_minor']) : 0.0,
            'total' => $quote !== null ? $this->major($quote->totalMinor) : 0.0,
            'pricingRevision' => $quote?->pricingRevision,
            'coupon' => $quote?->coupon,
            'issues' => array_values($data['issues'] ?? []),
            'availability' => $availability,
            'version' => (int) $cart->version,
            'updatedAt' => $cart->updated_at?->toIso8601String(),
        ];
    }
}
