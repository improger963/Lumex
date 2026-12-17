<?php

namespace App\Services\Cart;

use App\Enums\CartStatus;
use App\Exceptions\ApiException;
use App\Models\Cart;
use App\Models\CartItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\User;
use App\Services\Inventory\AvailabilityService;
use App\Services\Inventory\SellableItems;
use App\Services\Pricing\PricingContext;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\QuoteResult;
use App\Support\Qty;
use Illuminate\Support\Str;

/**
 * THE authoritative cart engine (Backend V6 §04-§09).
 *
 * One place that owns cart identity, item mutation, eligibility validation and
 * quotation. It never computes a price itself — every commercial number comes
 * from PricingEngine::quote() fed the resolved cart lines (§09), and it never
 * reserves stock on add (§08). Guest carts are addressed only by an opaque
 * token; customer carts are unique-live per user. Ownership enforcement lives
 * here + the Policy so a guest token can never read another shopper's cart.
 */
final class CartEngine
{
    public function __construct(
        private readonly SellableItems $sellables,
        private readonly PricingEngine $pricing,
        private readonly AvailabilityService $availability,
    ) {}

    /**
     * Resolve the caller's live cart, creating one when absent. Guests are keyed
     * by an issued opaque token (§05); authenticated users have at most one live
     * cart, restored across devices (§06). Touches the expiry window on activity.
     */
    public function resolve(?User $user, ?string $guestToken): Cart
    {
        if ($user !== null) {
            $cart = Cart::query()->where('user_id', $user->id)->live()->latest('last_seen_at')->first();

            if ($cart === null) {
                $cart = Cart::query()->create([
                    'user_id' => $user->id,
                    'status' => CartStatus::Active,
                    'currency' => config('lumex.orders.currency', 'AMD'),
                    'expires_at' => now()->addDays((int) config('lumex.orders.customer_cart_ttl_days', 90)),
                    'last_seen_at' => now(),
                ]);
            }

            return $this->touch($cart);
        }

        // Guest: a valid token restores the cart; otherwise issue a new one.
        if ($guestToken !== null && $guestToken !== '') {
            $cart = Cart::query()->where('guest_token', $guestToken)->live()->first();
            if ($cart !== null) {
                return $this->touch($cart);
            }
        }

        return Cart::query()->create([
            'guest_token' => bin2hex(random_bytes(24)), // 48 hex chars, high entropy (§05)
            'status' => CartStatus::Active,
            'currency' => config('lumex.orders.currency', 'AMD'),
            'expires_at' => now()->addDays((int) config('lumex.orders.guest_cart_ttl_days', 30)),
            'last_seen_at' => now(),
        ]);
    }

    /** Enforce that this cart belongs to the given identity (§06/§36). */
    public function assertOwnership(Cart $cart, ?User $user, ?string $guestToken): void
    {
        // A cart resolve() just minted for THIS caller is owned by definition —
        // resolve() can never hand back someone else's cart without a matching
        // token, so the first anonymous write (no token presented yet) passes (§05).
        if ($cart->wasRecentlyCreated) {
            return;
        }

        if ($user !== null) {
            if ($cart->user_id !== $user->id) {
                throw new ApiException(403, 'FORBIDDEN', __('cart.errors.FORBIDDEN'));
            }

            return;
        }

        if ($guestToken === null || ! hash_equals((string) $cart->guest_token, $guestToken)) {
            throw new ApiException(403, 'FORBIDDEN', __('cart.errors.FORBIDDEN'));
        }
    }

    /** Add or merge a line. Never reserves stock (§08). */
    public function addItem(Cart $cart, string $type, int $id, string $qty): CartItem
    {
        $resolved = $this->validateLine($type, $id, $qty);
        $product = $resolved['product'];

        $existing = CartItem::query()
            ->where('cart_id', $cart->id)
            ->where('sellable_type', $resolved['type'])
            ->where('sellable_id', $resolved['id'])
            ->first();

        if ($existing !== null) {
            $existing->quantity = Qty::add((string) $existing->quantity, $qty);
            $existing->save();
            $this->touch($cart);

            return $existing;
        }

        $item = CartItem::query()->create([
            'cart_id' => $cart->id,
            'sellable_type' => $resolved['type'],
            'sellable_id' => $resolved['id'],
            'product_id' => (int) $product->id,
            'variant_id' => $resolved['variant']?->id,
            'quantity' => $qty,
        ]);
        $this->touch($cart);

        return $item;
    }

    /** Add by catalog SKU (variant SKU wins, then product SKU) — same line identity as addItem(). */
    public function addItemBySku(Cart $cart, string $sku, string $qty): CartItem
    {
        $resolved = $this->sellables->resolveBySku(trim($sku));

        return $this->addItem($cart, $resolved['type'], $resolved['id'], $qty);
    }

    public function updateItem(Cart $cart, int $itemId, string $qty): CartItem
    {
        $item = $this->findItem($cart, $itemId);

        if (! Qty::isPositive($qty)) {
            throw new ApiException(422, 'ZERO_QUANTITY', __('cart.errors.ZERO_QUANTITY'));
        }

        // Re-validate against the same sellable so a stale line cannot hide an
        // unpublished product (§08).
        $this->validateLine((string) $item->sellable_type, (int) $item->sellable_id, $qty, enforceInteger: false);
        $item->quantity = $qty;
        $item->save();
        $this->touch($cart);

        return $item;
    }

    public function removeItem(Cart $cart, int $itemId): void
    {
        $this->findItem($cart, $itemId)->delete();
        $this->touch($cart);
    }

    public function clear(Cart $cart): void
    {
        $cart->items()->delete();
        $this->touch($cart);
    }

    /** Store the (normalized) coupon code; validation happens at quote time (§09). */
    public function setCoupon(Cart $cart, ?string $code): Cart
    {
        $cart->coupon_code = PricingContext::normalize($code);
        $cart->save();
        $this->touch($cart);

        return $cart;
    }

    /** The commercial context for this cart's owner (§08: server-side eligibility). */
    public function context(Cart $cart, ?User $user): PricingContext
    {
        return $user !== null
            ? PricingContext::forUser($user, $cart->coupon_code)
            : PricingContext::guest($cart->coupon_code);
    }

    /**
     * Authoritative cart quotation (§09). Unpriced lines are excluded from the
     * commercial total and surfaced as issues rather than priced to zero (§06).
     * Coupons are validated but NEVER consumed here (§09).
     *
     * @return array{quote: QuoteResult|null, lines: list<array<string,mixed>>, issues: list<array<string,mixed>>}
     */
    public function quote(Cart $cart, ?User $user): array
    {
        $cart->loadMissing('items');

        $ctx = $this->context($cart, $user);
        $maxLines = (int) config('lumex.pricing.max_quote_lines', 100);
        $items = $cart->items->take($maxLines);

        $lines = [];
        $issues = [];

        foreach ($items as $item) {
            try {
                $resolved = $this->validateLine(
                    (string) $item->sellable_type,
                    (int) $item->sellable_id,
                    (string) $item->quantity,
                );
                $lines[] = [
                    'type' => $resolved['type'],
                    'id' => $resolved['id'],
                    'qty' => (string) $item->quantity,
                    '_item' => $item,
                    '_meta' => $resolved,
                ];
            } catch (ApiException $e) {
                $issues[] = [
                    'line_id' => $item->id,
                    'sellable_type' => $item->sellable_type,
                    'sellable_id' => $item->sellable_id,
                    'code' => $e->errorCode,
                ];
            }
        }

        $quote = null;

        if ($lines !== []) {
            $quoteLines = array_map(
                static fn (array $l): array => ['type' => $l['type'], 'id' => $l['id'], 'qty' => $l['qty']],
                $lines,
            );

            try {
                $quote = $this->pricing->quote($quoteLines, $ctx);
            } catch (ApiException $e) {
                if ($e->errorCode !== 'NOT_PURCHASABLE') {
                    throw $e;
                }
                // A line lost its price between validate and quote: report, never zero-price (§06).
                $quote = null;
                foreach ($lines as $l) {
                    $issues[] = [
                        'line_id' => $l['_item']->id,
                        'sellable_type' => $l['type'],
                        'sellable_id' => $l['id'],
                        'code' => 'NOT_PURCHASABLE',
                    ];
                }
            }
        }

        return ['quote' => $quote, 'lines' => $lines, 'issues' => $issues];
    }

    /**
     * Line eligibility validation (§08): existence, publication, sellable
     * identity and quantity arithmetic. Availability is advisory here — a cart
     * line may exceed stock and be surfaced as an issue, but is not rejected on
     * add (§08 "do not reserve inventory merely because an item is added").
     *
     * @return array{type:string,id:int,product:Product,variant:?ProductVariant,unit:string}
     */
    private function validateLine(string $type, int $id, string $qty, bool $enforceInteger = true): array
    {
        if (! Qty::isPositive($qty)) {
            throw new ApiException(422, 'ZERO_QUANTITY', __('cart.errors.ZERO_QUANTITY'));
        }

        $resolved = $this->sellables->resolve($type, $id);

        if (! $resolved['product']->isPublished()) {
            throw new ApiException(422, 'NOT_PUBLISHED', __('cart.errors.NOT_PUBLISHED'));
        }

        // Fractional quantities only for whitelisted units; indivisible otherwise.
        if ($enforceInteger && ! $this->allowsFraction($resolved['unit']) && ! Qty::isInteger($qty)) {
            throw new ApiException(422, 'INVALID_QUANTITY', __('cart.errors.INVALID_QUANTITY'));
        }

        return $resolved;
    }

    private function allowsFraction(string $unit): bool
    {
        $fractional = [
            'm', 'mt', 'lm', 'linear_meter', 'linear-meter',
            'm2', 'sqm', 'square_meter', 'square-meter',
            'm3', 'cbm', 'cube_meter', 'kg', 'g', 't', 'l', 'ml', 'measurement',
        ];

        return in_array(strtolower($unit), $fractional, true);
    }

    /** Per-line availability snapshot for display; never reserves (§08). */
    public function availabilityFor(Cart $cart): array
    {
        $productIds = $cart->items->pluck('product_id')->unique()->all();
        if ($productIds === []) {
            return [];
        }

        return $this->availability->forProducts($productIds);
    }

    /**
     * Deterministic guest→customer cart merge on authentication (§07).
     *
     * Rules: an already-merged/converted guest cart is a no-op (idempotent, never
     * a double merge). If the user has no live cart the guest cart is simply
     * adopted. Otherwise lines are folded by sellable identity — matching lines
     * sum their quantities (both selections preserved), new lines move across, and
     * a merged line whose combined quantity exceeds the target line's stock is
     * reported as an explicit conflict instead of being silently dropped. The
     * guest cart is marked merged and points at the survivor.
     *
     * @return array{cart: Cart, merged: bool, conflicts: list<array<string,mixed>>}
     */
    public function mergeGuestCart(User $user, ?string $guestToken): array
    {
        if ($guestToken === null || $guestToken === '') {
            return ['cart' => $this->resolve($user, null), 'merged' => false, 'conflicts' => []];
        }

        // Only an active guest cart is mergeable; a settled one replays as a no-op.
        $guest = Cart::query()->where('guest_token', $guestToken)->live()->first();
        if ($guest === null || $guest->user_id === $user->id) {
            return ['cart' => $this->resolve($user, null), 'merged' => false, 'conflicts' => []];
        }

        $target = Cart::query()->where('user_id', $user->id)->live()->first();

        if ($target === null) {
            // Adopt the guest cart wholesale: reassign ownership, drop the token.
            $guest->forceFill(['user_id' => $user->id, 'guest_token' => null])->save();

            return ['cart' => $this->touch($guest), 'merged' => true, 'conflicts' => []];
        }

        $guest->loadMissing('items');
        $conflicts = [];

        foreach ($guest->items as $line) {
            $existing = CartItem::query()
                ->where('cart_id', $target->id)
                ->where('sellable_type', $line->sellable_type)
                ->where('sellable_id', $line->sellable_id)
                ->first();

            if ($existing === null) {
                $line->forceFill(['cart_id' => $target->id])->save();

                continue;
            }

            // Preserve both selections by summing; flag if the survivor exceeds
            // its own line ceiling so nothing is silently lost (§07).
            $combined = Qty::add((string) $existing->quantity, (string) $line->quantity);
            $max = $existing->max_qty_per_line !== null ? (string) $existing->max_qty_per_line : null;

            if ($max !== null && Qty::gt($combined, $max)) {
                $conflicts[] = [
                    'sellable_type' => $existing->sellable_type,
                    'sellable_id' => $existing->sellable_id,
                    'requested' => $combined,
                    'max_allowed' => $max,
                ];
                $combined = $max;
            }

            $existing->quantity = $combined;
            $existing->save();
            $line->delete();
        }

        $guest->forceFill([
            'status' => CartStatus::Merged,
            'merged_into_cart_id' => $target->id,
        ])->save();

        return ['cart' => $this->touch($target), 'merged' => true, 'conflicts' => $conflicts];
    }

    private function findItem(Cart $cart, int $itemId): CartItem
    {
        $item = CartItem::query()->where('cart_id', $cart->id)->where('id', $itemId)->first();
        if ($item === null) {
            throw new ApiException(404, 'NOT_FOUND', __('cart.errors.ITEM_NOT_FOUND'));
        }

        return $item;
    }

    private function touch(Cart $cart): Cart
    {
        $ttl = $cart->user_id !== null
            ? (int) config('lumex.orders.customer_cart_ttl_days', 90)
            : (int) config('lumex.orders.guest_cart_ttl_days', 30);

        $cart->forceFill([
            'last_seen_at' => now(),
            'expires_at' => now()->addDays($ttl),
        ])->save();

        return $cart;
    }

    /** Convenience: a fresh opaque token helper used by the guest-cart cookie. */
    public static function newToken(): string
    {
        return (string) Str::random(48);
    }
}
