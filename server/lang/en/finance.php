<?php

return [
    'account_classes' => [
        'asset' => 'Asset',
        'liability' => 'Liability',
        'equity' => 'Equity',
        'revenue' => 'Revenue',
        'cogs' => 'Cost of goods sold',
        'operating_expense' => 'Operating expense',
        'other_income' => 'Other income',
        'other_expense' => 'Other expense',
    ],

    'directions' => [
        'debit' => 'Debit',
        'credit' => 'Credit',
    ],

    'entry_statuses' => [
        'draft' => 'Draft',
        'posted' => 'Posted',
        'reversed' => 'Reversed',
    ],

    'period_statuses' => [
        'open' => 'Open',
        'closing' => 'Closing',
        'closed' => 'Closed',
    ],

    'period_errors' => [
        'range_out_of_range' => 'A financial period may not end after 2038-01-31: the journal ledger stores its posting timestamp in a MySQL TIMESTAMP column.',
    ],

    'source_domains' => [
        'order' => 'Order',
        'payment' => 'Payment',
        'refund' => 'Refund',
        'return' => 'Return',
        'fulfillment' => 'Fulfillment',
        'goods_receipt' => 'Goods receipt',
        'supplier_invoice' => 'Supplier invoice',
        'supplier_payment' => 'Supplier payment',
        'supplier_return' => 'Supplier return',
        'expense' => 'Expense',
        'cash' => 'Cash',
        'bank' => 'Bank',
        'transfer' => 'Transfer',
        'adjustment' => 'Adjustment',
        'opening' => 'Opening balance',
        'manual' => 'Manual',
    ],

    'posting_job_statuses' => [
        'pending' => 'Pending',
        'processing' => 'Processing',
        'posted' => 'Posted',
        'failed' => 'Failed',
        'ignored' => 'Ignored',
    ],

    'posting_types' => [
        'payment_received' => 'Payment received',
        'sale_revenue_recognized' => 'Sale revenue recognized',
        'cost_of_goods_sold_recognized' => 'Cost of goods sold',
        'customer_advance_allocated' => 'Customer advance allocated',
        'goods_receipt_recognized' => 'Goods receipt recognized',
        'supplier_invoice_recognized' => 'Supplier invoice recognized',
        'supplier_payment_confirmed' => 'Supplier payment confirmed',
        'supplier_advance_recorded' => 'Supplier advance recorded',
        'supplier_advance_allocated' => 'Supplier advance allocated',
        'supplier_return_recognized' => 'Supplier return recognized',
        'income_recorded' => 'Income recorded',
        'expense_recorded' => 'Expense recorded',
        'internal_transfer_executed' => 'Internal transfer posted',
        'customer_refund_issued' => 'Customer refund issued',
        'customer_return_restocked' => 'Customer return restocked',
    ],

    'receivable_statuses' => [
        'open' => 'Open',
        'partially_settled' => 'Partially settled',
        'settled' => 'Settled',
        'void' => 'Void',
    ],

    'supplier_invoice_statuses' => [
        'draft' => 'Draft',
        'submitted' => 'Submitted',
        'under_review' => 'Under review',
        'approved' => 'Approved',
        'recognized' => 'Recognized',
        'rejected' => 'Rejected',
        'cancelled' => 'Cancelled',
    ],

    'supplier_payable_statuses' => [
        'open' => 'Open',
        'partially_settled' => 'Partially settled',
        'settled' => 'Settled',
        'cancelled' => 'Cancelled',
    ],

    'supplier_payment_statuses' => [
        'draft' => 'Draft',
        'pending' => 'Pending',
        'confirmed' => 'Confirmed',
        'rejected' => 'Rejected',
        'cancelled' => 'Cancelled',
    ],

    'grni_statuses' => [
        'open' => 'Open',
        'partially_invoiced' => 'Partially invoiced',
        'fully_invoiced' => 'Fully invoiced',
        'cancelled' => 'Cancelled',
    ],

    'supplier_credit_statuses' => [
        'issued' => 'Issued',
        'partially_applied' => 'Partially applied',
        'fully_applied' => 'Fully applied',
        'refunded' => 'Refunded',
        'cancelled' => 'Cancelled',
    ],
];
