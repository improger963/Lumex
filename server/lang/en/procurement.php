<?php

/*
|--------------------------------------------------------------------------
| Procurement domain strings — English (framework fallback)
|--------------------------------------------------------------------------
|
| Human-readable messages for the stable machine error codes the procurement
| Actions throw, plus enum label groups used by PurchaseOrderStatus /
| GoodsReceiptStatus / SupplierReturnStatus::label() and a few receipt/return
| note defaults. Armenian (hy) is the primary locale; this file is the safe
| fallback. Keys MUST stay identical across hy/ru/en (V4 §24).
|
*/

return [

    'errors' => [
        // Suppliers (§14).
        'SUPPLIER_NAME_REQUIRED' => 'A supplier name is required.',
        'SUPPLIER_NAME_TAKEN' => 'A supplier with that name already exists.',
        'SUPPLIER_TAX_ID_TAKEN' => 'That tax/registration ID is already assigned to another supplier.',
        'SUPPLIER_HAS_HISTORY' => 'This supplier has purchase history and can only be deactivated, never deleted.',
        'SUPPLIER_HAS_PRODUCTS' => 'This supplier still has linked products. Detach them before deleting.',
        // Purchase orders (§16).
        'PO_LINES_REQUIRED' => 'A purchase order needs at least one line.',
        'PO_LINE_NOT_FOUND' => 'One of the purchase order lines could not be found.',
        'PO_LINE_PRICE_REQUIRED' => 'Each line needs an explicit or recorded supplier price; none was invented.',
        'INVALID_PRICE' => 'The unit price must be a non-negative number.',
        'DISCOUNT_OVER_SUBTOTAL' => 'The discount cannot exceed the order subtotal.',
        'NEGATIVE_TOTAL' => 'The resulting order total cannot be negative.',
        'PO_LOCKED' => 'This purchase order is approved and frozen; it can no longer be edited.',
        'PO_NOT_RECEIVABLE' => 'Goods can only be received against an approved or ordered purchase order.',
        'INVALID_EXCHANGE_RATE' => 'The exchange rate must be a positive number.',
        // Goods receipts (§17).
        'RECEIPT_QTY_INVALID' => 'A receipt quantity must be a non-negative number.',
        'OVER_RECEIPT' => 'You cannot receive more than the outstanding ordered quantity.',
        // Supplier returns (§18).
        'RETURN_LINES_REQUIRED' => 'A supplier return needs at least one line.',
        'RETURN_NOT_ELIGIBLE' => 'These goods are not eligible for return to the supplier.',
        'RETURN_OVER_ELIGIBLE' => 'You cannot return more than the eligible received quantity.',
        // Supplier accounting (V8.2.3 §07).
        'DUPLICATE_INVOICE' => 'An active supplier invoice with that number and currency already exists.',
        'INVOICE_NOT_APPROVABLE' => 'Only a submitted or under-review invoice can be approved.',
        'INVOICE_NOT_RECOGNIZABLE' => 'Only an approved invoice can be recognized.',
        'INVOICE_ALREADY_CANCELLED' => 'This invoice has already been cancelled.',
        'PAYMENT_NOT_CONFIRMABLE' => 'Only a pending supplier payment can be confirmed.',
        'ADVANCE_NOT_AVAILABLE' => 'No supplier advance is available for this supplier and currency.',
    ],

    'purchase_order_statuses' => [
        'draft' => 'Draft',
        'pending_approval' => 'Pending approval',
        'approved' => 'Approved',
        'ordered' => 'Ordered',
        'partially_received' => 'Partially received',
        'received' => 'Received',
        'cancelled' => 'Cancelled',
        'closed' => 'Closed',
    ],

    'receipt_statuses' => [
        'posted' => 'Posted',
        'cancelled' => 'Cancelled',
    ],

    'supplier_return_statuses' => [
        'issued' => 'Issued',
        'cancelled' => 'Cancelled',
    ],

    'receipts' => [
        'cancelled' => 'Goods receipt cancelled',
        'rejected_default' => 'Rejected at receipt',
    ],

    'returns' => [
        'cancelled' => 'Supplier return cancelled',
    ],

];
