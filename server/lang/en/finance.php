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
    ],

    'receivable_statuses' => [
        'open' => 'Open',
        'partially_settled' => 'Partially settled',
        'settled' => 'Settled',
        'void' => 'Void',
    ],
];
