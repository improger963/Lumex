<?php

namespace App\Models;

use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderFulfillmentStatus;
use App\Enums\OrderPaymentStatus;
use App\Enums\OrderSource;
use App\Enums\OrderStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Str;

/**
 * The authoritative sales order (§15-§21). Four independent state dimensions,
 * frozen integer-minor totals and immutable snapshots. `order_number` and
 * `guest_access_token` are identity/presentation only — never authorization
 * (§17/§30). Cost lives on order_items and is never exposed to the storefront.
 */
class Order extends Model
{
    protected $table = 'orders';

    protected $fillable = [
        'uuid', 'order_number', 'guest_access_token', 'user_id', 'created_by_staff_id',
        'source', 'visitor_id', 'status', 'payment_status', 'fulfillment_status',
        'delivery_status', 'payment_method', 'delivery_method', 'currency',
        'subtotal_minor', 'discount_minor', 'tax_minor', 'delivery_fee_minor', 'total_minor',
        'pricing_revision', 'coupon_code', 'coupon_reservation_id', 'checkout_session_id',
        'customer_note', 'placed_at', 'confirmed_at', 'completed_at', 'cancelled_at', 'version',
    ];

    protected $hidden = ['guest_access_token', 'visitor_id'];

    protected function casts(): array
    {
        return [
            'source' => OrderSource::class,
            'status' => OrderStatus::class,
            'payment_status' => OrderPaymentStatus::class,
            'fulfillment_status' => OrderFulfillmentStatus::class,
            'delivery_status' => OrderDeliveryStatus::class,
            'subtotal_minor' => 'integer',
            'discount_minor' => 'integer',
            'tax_minor' => 'integer',
            'delivery_fee_minor' => 'integer',
            'total_minor' => 'integer',
            'pricing_revision' => 'integer',
            'placed_at' => 'datetime',
            'confirmed_at' => 'datetime',
            'completed_at' => 'datetime',
            'cancelled_at' => 'datetime',
            'version' => 'integer',
        ];
    }

    protected static function booted(): void
    {
        static::creating(function (self $order): void {
            $order->uuid ??= (string) Str::uuid();
        });
    }

    /**
     * `{order}` binds by surrogate id OR the customer-facing order number, so the
     * storefront can address an order by the number it displays. Binding is
     * identity only — every route still authorizes through OrderPolicy (§30).
     */
    public function resolveRouteBinding($value, $field = null): ?self
    {
        if ($field !== null) {
            return $this->newQuery()->where($field, $value)->first();
        }

        $value = (string) $value;

        return ctype_digit($value)
            ? $this->newQuery()->whereKey((int) $value)->first()
            : $this->newQuery()->where('order_number', $value)->first();
    }

    /** @return HasMany<OrderItem> */
    public function items(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    /** @return HasMany<OrderAddress> */
    public function addresses(): HasMany
    {
        return $this->hasMany(OrderAddress::class);
    }

    /** @return HasOne<OrderPricingSnapshot> */
    public function pricingSnapshot(): HasOne
    {
        return $this->hasOne(OrderPricingSnapshot::class);
    }

    /** @return HasMany<OrderStatusHistory> */
    public function statusHistory(): HasMany
    {
        return $this->hasMany(OrderStatusHistory::class);
    }

    /** @return HasMany<OrderInventoryAllocation> */
    public function allocations(): HasMany
    {
        return $this->hasMany(OrderInventoryAllocation::class);
    }

    /** @return HasOne<OrderCancellation> */
    public function cancellation(): HasOne
    {
        return $this->hasOne(OrderCancellation::class);
    }

    /** @return HasMany<OrderNote> */
    public function notes(): HasMany
    {
        return $this->hasMany(OrderNote::class);
    }

    /** @return HasMany<OrderDocument> */
    public function documents(): HasMany
    {
        return $this->hasMany(OrderDocument::class);
    }

    /** @return BelongsTo<User> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** @return BelongsTo<CheckoutSession> */
    public function checkoutSession(): BelongsTo
    {
        return $this->belongsTo(CheckoutSession::class);
    }

    /** @return HasMany<PaymentIntent> */
    public function paymentIntents(): HasMany
    {
        return $this->hasMany(PaymentIntent::class);
    }

    /** @return HasMany<Refund> */
    public function refunds(): HasMany
    {
        return $this->hasMany(Refund::class);
    }

    /** @param  Builder<self>  $query */
    public function scopeOpen(Builder $query): Builder
    {
        return $query->whereNotIn('status', [OrderStatus::Completed, OrderStatus::Cancelled]);
    }

    public function isTerminal(): bool
    {
        return $this->status->isTerminal();
    }
}
