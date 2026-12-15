<?php

namespace App\Policies;

use App\Enums\PurchaseOrderStatus;
use App\Models\PurchaseOrder;
use App\Models\User;

/**
 * Purchase order lifecycle (V4 §16 / §24). Draft work (create/update/cancel of a
 * draft) requires the reused `purchases` permission; sending for approval and
 * approving are privileged and require `purchases.manage`, so a buyer can
 * prepare an order they may not authorize. Goods receipt posting belongs to the
 * receipt surface (GoodsReceiptPolicy) but is mirrored here as `receive` because
 * the endpoint nests under the PO. PO totals carry cost figures: `viewCost`
 * reuses the products.costPrice gate (§24 confidential-cost rule).
 */
final class PurchaseOrderPolicy
{
    public function viewAny(User $actor): bool
    {
        return $actor->canPermission('purchases');
    }

    public function view(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases');
    }

    public function create(User $actor): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Draft edits only — SubmitPurchaseOrder locks the line set. */
    public function update(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases');
    }

    public function submit(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Approval is a management act: `purchases.manage` (§16 / §24). */
    public function approve(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases.manage');
    }

    /** Mark approved POs as physically ordered with the supplier. */
    public function order(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Receiving against an open PO (posts via PostGoodsReceipt). */
    public function receive(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases');
    }

    /** Draft/pending cancellation is buyer work; cancelling an already approved
     *  or ordered PO is a management act (§16). */
    public function cancel(User $actor, PurchaseOrder $po): bool
    {
        return in_array(
            $po->status,
            [PurchaseOrderStatus::Draft, PurchaseOrderStatus::PendingApproval],
            true,
        )
            ? $actor->canPermission('purchases')
            : $actor->canPermission('purchases.manage');
    }

    /** Closing a fully received PO is final; management grant. */
    public function close(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('purchases.manage');
    }

    /** Whether the caller may see line unit costs and totals (§24). */
    public function viewCost(User $actor, PurchaseOrder $po): bool
    {
        return $actor->canPermission('products.costPrice');
    }
}
