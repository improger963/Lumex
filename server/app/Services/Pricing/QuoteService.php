<?php

namespace App\Services\Pricing;

use App\Enums\PriceQuotePurpose;
use App\Exceptions\ApiException;
use App\Models\InventoryBalance;
use App\Models\PriceQuote;
use App\Models\PriceQuoteItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Support\DocumentNumbers;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;

/**
 * Quote persistence and admin preview on top of PricingEngine (§22 / §24 / §26).
 *
 * The engine computes; this service is the ONLY writer of price_quotes rows.
 * A persisted quote is fully immutable — model booted() blocks update/delete —
 * and its `snapshot` carries every §24 field, including product/variant ids
 * and SKUs resolved once at calculation time, so historical quotes never
 * re-read current catalog rows and never recalculate under new promotions.
 * Preview (§26) runs the real engine through the same code path but never
 * persists and never touches inventory, coupon usage or accounts.
 */
final class QuoteService
{
    public function __construct(
        private readonly PricingEngine $engine,
        private readonly PricingTransaction $tx,
    ) {}

    /**
     * Compute and persist an authoritative quote.
     *
     * @param  list<array{type: string, id: int, qty: string}>  $lines
     */
    public function quote(
        array $lines,
        PricingContext $ctx,
        PriceQuotePurpose $purpose = PriceQuotePurpose::Cart,
        ?User $actor = null,
        ?string $idempotencyKey = null,
    ): PriceQuote {
        $result = $this->engine->quote($lines, $ctx);

        if ($idempotencyKey === null) {
            return $this->persist($result, $ctx, $purpose, $actor, null);
        }

        try {
            return $this->persist($result, $ctx, $purpose, $actor, $idempotencyKey);
        } catch (QueryException $e) {
            if (! $this->tx->isDuplicateKey($e)) {
                throw $e;
            }

            // DB-backed idempotency: replay the original stored quote (§19/§33).
            return PriceQuote::query()->where('idempotency_key', $idempotencyKey)->firstOrFail();
        }
    }

    /** Side-effect-free administrative preview (§26). */
    public function preview(array $lines, PricingContext $ctx): QuoteResult
    {
        return $this->engine->quote($lines, $ctx);
    }

    /** Persist an already-computed result (cart flow that quoted, then commits). */
    public function store(
        QuoteResult $result,
        PricingContext $ctx,
        PriceQuotePurpose $purpose = PriceQuotePurpose::Cart,
        ?User $actor = null,
        ?string $idempotencyKey = null,
    ): PriceQuote {
        if ($idempotencyKey !== null) {
            $existing = PriceQuote::query()->where('idempotency_key', $idempotencyKey)->first();

            if ($existing !== null) {
                return $existing;
            }
        }

        return $this->persist($result, $ctx, $purpose, $actor, $idempotencyKey);
    }

    /** Ownership-gated read: internal ids never leak, public_id always. */
    public function findFor(User $actor, string $publicId): PriceQuote
    {
        $quote = PriceQuote::query()->where('public_id', $publicId)->first();

        $staff = array_intersect($actor->roleNames(), ['admin', 'manager']) !== [];

        if ($quote === null || (! $staff && (int) $quote->user_id !== (int) $actor->id)) {
            throw new ApiException(404, 'QUOTE_NOT_FOUND', __('pricing.errors.QUOTE_NOT_FOUND'));
        }

        return $quote;
    }

    private function persist(
        QuoteResult $result,
        PricingContext $ctx,
        PriceQuotePurpose $purpose,
        ?User $actor,
        ?string $idempotencyKey,
    ): PriceQuote {
        $refs = $this->references($result->lines);

        return $this->tx->run(function () use ($result, $ctx, $purpose, $actor, $idempotencyKey, $refs): PriceQuote {
            $quote = PriceQuote::query()->create([
                'reference' => DocumentNumbers::next('PQ', 'price_quotes', 'reference'),
                'user_id' => $ctx->userId(),
                'purpose' => $purpose->value,
                'currency' => $result->currency,
                'pricing_revision' => $result->pricingRevision,
                'tax_mode' => $result->tax['mode'],
                'tax_rate' => $result->tax['rate'],
                'coupon_code' => $result->coupon['code'] ?? null,
                'subtotal_minor' => $result->subtotalMinor,
                'discount_minor' => $result->discountMinor,
                'tax_minor' => $result->tax['tax_minor'],
                'total_minor' => $result->totalMinor,
                'snapshot' => $this->snapshotWithRefs($result, $refs, $ctx),
                'idempotency_key' => $idempotencyKey,
                'expires_at' => $result->expiresAt,
                'created_by' => $actor?->id,
            ]);

            foreach ($result->lines as $line) {
                $key = $line['sellable_type'].':'.$line['sellable_id'];
                $ref = $refs[$key] ?? null;

                PriceQuoteItem::query()->create([
                    'price_quote_id' => $quote->id,
                    'sellable_type' => $line['sellable_type'],
                    'sellable_id' => $line['sellable_id'],
                    'product_id' => $ref['product_id'] ?? 0,
                    'variant_id' => $ref['variant_id'] ?? null,
                    'quantity' => $line['quantity'],
                    'unit_base_minor' => $line['unit_base_minor'],
                    'unit_final_minor' => $line['unit_final_minor'],
                    'line_discount_minor' => $line['line_discount_minor'],
                    'line_total_minor' => $line['line_total_minor'],
                    'price_list_code' => $line['price_list_code'],
                    'breakdown' => [
                        'applied' => $line['applied'],
                        'tier' => $line['tier'],
                        'promotion_id' => $line['promotion_id'],
                        'cart_allocation_minor' => $line['cart_discount_minor'] ?? 0,
                        'sku' => $ref['sku'] ?? null,
                    ],
                ]);
            }

            return $quote;
        });
    }

    /**
     * §24 provenance snapshot: product/variant ids and SKUs pinned at
     * calculation time, batched, stored inside the quote's own json.
     *
     * @param  list<array<string, mixed>>  $lines
     * @return array<string, mixed>
     */
    private function snapshotWithRefs(QuoteResult $result, array $refs, PricingContext $ctx): array
    {
        $snapshot = $result->snapshot();

        foreach ($snapshot['lines'] as &$line) {
            $ref = $refs[$line['sellable_type'].':'.$line['sellable_id']] ?? [];
            $line['product_id'] = $ref['product_id'] ?? null;
            $line['variant_id'] = $ref['variant_id'] ?? null;
            $line['sku'] = $ref['sku'] ?? null;
        }
        unset($line);

        $snapshot['customer_group'] = $ctx->group?->value;

        return $snapshot;
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @return array<string, array{product_id: int, variant_id: int|null, sku: string|null}>
     */
    private function references(array $lines): array
    {
        $productIds = [];
        $variantIds = [];

        foreach ($lines as $line) {
            if ($line['sellable_type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variantIds[] = (int) $line['sellable_id'];
            } else {
                $productIds[] = (int) $line['sellable_id'];
            }
        }

        /** @var Collection<int, Product> $products */
        $products = $productIds === []
            ? new Collection
            : Product::query()->whereIn('id', $productIds)->get()->keyBy('id');

        /** @var Collection<int, ProductVariant> $variants */
        $variants = $variantIds === []
            ? new Collection
            : ProductVariant::query()->whereIn('id', $variantIds)->get()->keyBy('id');

        $refs = [];

        foreach ($lines as $line) {
            $key = $line['sellable_type'].':'.$line['sellable_id'];

            if ($line['sellable_type'] === InventoryBalance::SELLABLE_VARIANT) {
                $variant = $variants->get((int) $line['sellable_id']);

                $refs[$key] = [
                    'product_id' => $variant === null ? 0 : (int) $variant->product_id,
                    'variant_id' => $variant === null ? null : (int) $variant->id,
                    'sku' => $variant?->sku,
                ];
            } else {
                $product = $products->get((int) $line['sellable_id']);

                $refs[$key] = [
                    'product_id' => $product === null ? 0 : (int) $product->id,
                    'variant_id' => null,
                    'sku' => $product?->sku,
                ];
            }
        }

        return $refs;
    }
}
