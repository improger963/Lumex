<?php

/*
|--------------------------------------------------------------------------
| Inventory domain strings — English (framework fallback)
|--------------------------------------------------------------------------
|
| Human-readable messages for the stable machine error codes the Actions throw
| (ApiExceptionRenderer keeps the `code` as the contract), plus enum label
| groups used by MovementType/AdjustmentReason/TransferStatus/CountStatus/
| ReservationStatus::label(). Armenian (hy) is the primary locale; this file is
| the safe fallback. Keys MUST stay identical across hy/ru/en (V4 §24 / §27).
|
*/

return [

    'errors' => [
        // Sellable identity (§04).
        'SELLABLE_NOT_FOUND' => 'That stock item could not be found.',
        'INVALID_SELLABLE' => 'Stock can only be held for a product without variants or for a single variant.',
        'PRODUCT_HAS_VARIANTS' => 'This product has variants; record stock against the individual variants instead.',
        // Quantity / unit rules (§06 / §07).
        'ZERO_QUANTITY' => 'The quantity must be greater than zero.',
        'NEGATIVE_QUANTITY' => 'The quantity cannot be negative.',
        'FRACTIONAL_NOT_ALLOWED' => 'This item is sold in whole units; fractional quantities are not allowed.',
        'NEGATIVE_STOCK' => 'The resulting on-hand stock cannot go below zero.',
        'NEGATIVE_RESERVATION' => 'The resulting reserved quantity cannot go below zero.',
        'INSUFFICIENT_STOCK' => 'There is not enough available stock for this operation.',
        // Adjustments (§11).
        'INVALID_ADJUSTMENT_REASON' => 'Choose a valid reason for this adjustment.',
        'ADJUSTMENT_NOTE_REQUIRED' => 'A note is required when the reason is "Other".',
        'COST_FORBIDDEN' => 'You are not allowed to set or view inventory cost figures.',
        'INVALID_UNIT_COST' => 'The unit cost must be a non-negative number.',
        'NOT_REVERSIBLE' => 'This movement can no longer be reversed.',
        // Warehouses (§10).
        'WAREHOUSE_NOT_FOUND' => 'The selected warehouse could not be found.',
        'WAREHOUSE_INACTIVE' => 'This warehouse is no longer active.',
        'WAREHOUSE_CODE_REQUIRED' => 'A warehouse code is required.',
        'WAREHOUSE_CODE_TAKEN' => 'That warehouse code is already in use.',
        'DEFAULT_WAREHOUSE_DELETE' => 'The default warehouse cannot be deleted. Set another warehouse as default first.',
        // Transfers (§12).
        'SAME_WAREHOUSE' => 'A transfer must move stock between two different warehouses.',
        'TRANSFER_LINES_REQUIRED' => 'Add at least one line to this transfer.',
        'DISPATCH_OVER_REQUESTED' => 'You cannot dispatch more than the requested quantity.',
        'NOTHING_TO_DISPATCH' => 'There is nothing left to dispatch on this transfer.',
        'NOTHING_TO_RECEIVE' => 'There is nothing left to receive on this transfer.',
        // Counts (§13).
        'INVALID_COUNT_SCOPE' => 'The count scope must be either "full" or "selected".',
        'COUNT_LINES_REQUIRED' => 'Add at least one counted line before submitting.',
        'COUNT_LINE_UNKNOWN' => 'One of the counted lines does not belong to this count session.',
        // Reservations (§10).
        'INVALID_RESERVATION_TRANSITION' => 'That reservation state change is not allowed.',
        // Receipts (§17).
        'RECEIPT_LINES_REQUIRED' => 'Add at least one receipt line.',
        'RECEIPT_LINE_UNKNOWN' => 'One of the receipt lines does not match an order line.',
        'RECEIPT_OVER_REMAINING' => 'You cannot receive more than the remaining outstanding quantity.',
        // Shared lifecycle / concurrency (§09).
        'TRANSITION_NOT_ALLOWED' => 'That status change is not allowed from the current state.',
        'VERSION_CONFLICT' => 'This record was changed by someone else. Reload and try again.',
        // Imports (§27).
        'IMPORT_SKU_REQUIRED' => 'Each row must carry a product or variant SKU.',
        'IMPORT_SELLABLE_NOT_FOUND' => 'No stock item matches the SKU ":sku". Create the product first — inventory import never invents one.',
        'IMPORT_QTY_REQUIRED' => 'A positive opening quantity is required for each row.',
        'IMPORT_WAREHOUSE_NOT_FOUND' => 'The warehouse for this row could not be resolved.',
        'IMPORT_DUPLICATE_ROW' => 'This stock item and warehouse were already seen on row :row.',
        'IMPORT_TOO_LARGE' => 'The import exceeds the maximum of :max rows.',
    ],

    'movement_types' => [
        'opening' => 'Opening balance',
        'goods_receipt' => 'Goods receipt',
        'stock_issue' => 'Stock issue',
        'adjustment_in' => 'Positive adjustment',
        'adjustment_out' => 'Negative adjustment',
        'transfer_dispatch' => 'Transfer dispatch',
        'transfer_receipt' => 'Transfer receipt',
        'customer_return' => 'Customer return',
        'supplier_return' => 'Supplier return',
        'reservation_created' => 'Reservation created',
        'reservation_released' => 'Reservation released',
        'reservation_consumed' => 'Reservation consumed',
    ],

    'adjustment_reasons' => [
        'opening' => 'Opening balance',
        'damaged' => 'Damaged stock',
        'lost' => 'Lost stock',
        'correction' => 'Inventory correction',
        'restock' => 'Restock',
        'count' => 'Count adjustment',
        'other' => 'Other',
    ],

    'transfer_statuses' => [
        'draft' => 'Draft',
        'approved' => 'Approved',
        'dispatched' => 'Dispatched',
        'partially_received' => 'Partially received',
        'received' => 'Received',
        'cancelled' => 'Cancelled',
    ],

    'count_statuses' => [
        'draft' => 'Draft',
        'in_progress' => 'In progress',
        'pending_approval' => 'Pending approval',
        'completed' => 'Completed',
        'cancelled' => 'Cancelled',
    ],

    'reservation_statuses' => [
        'active' => 'Active',
        'released' => 'Released',
        'consumed' => 'Consumed',
        'expired' => 'Expired',
    ],

    'counts' => [
        'approved_difference' => 'Count approval adjustment for :reference',
    ],

];
