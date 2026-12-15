<?php

namespace App\Policies;

use App\Models\GoodsReceipt;
use App\Models\User;

/**
 * Goods receipts against purchase orders (V4 §17 / §24). Posting a receipt is
 * procurement execution under `purchases`; over-receipt and cost legality live
 * in PostGoodsReceipt. Cancelling a receipt reverses stock (compensating
 * movements) and is therefore a management act requiring `purchases.manage`.
 * Received line unit costs feed valuation — confidential, `products.costPrice`.
 */
final class GoodsReceiptPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('purchases');
    }

    public function view(User $actor, GoodsReceipt $receipt): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Nested creation: POST /admin/purchase-orders/{id}/receipts. */
    public function create(User $actor): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Cancellation writes compensating receive reversals (§17). */
    public function cancel(User $actor, GoodsReceipt $receipt): bool
    {
        return $actor->canPermission('purchases.manage');
    }

    /** Whether the caller may see received unit costs (§24). */
    public function viewCost(User $actor, GoodsReceipt $receipt): bool
    {
        return $actor->canPermission('products.costPrice');
    }
}
