<?php

return [
    'account_classes' => [
        'asset' => 'Ակտիվ',
        'liability' => 'Պարտավորություն',
        'equity' => 'Սեփական կապիտալ',
        'revenue' => 'Եկամուտ',
        'cogs' => 'Վաճառված ապրանքի ինքնարժեք',
        'operating_expense' => 'Շահումների ծախս',
        'other_income' => 'Այլ եկամուտ',
        'other_expense' => 'Այլ ծախս',
    ],

    'directions' => [
        'debit' => 'Դեբետ',
        'credit' => 'Կրեդիտ',
    ],

    'posting_types' => [
        'payment_received' => 'Վճարում ընդունված',
        'sale_revenue_recognized' => 'Վաճառքի եկամուտ ճանաչված',
        'cost_of_goods_sold_recognized' => 'Արտադրանքի ինքնարժեք ճանաչված',
        'customer_advance_allocated' => 'Հաճախորդի նախավճարը հատկացված',
        'goods_receipt_recognized' => 'Ապրանքի ընդունում ճանաչված',
        'supplier_invoice_recognized' => 'Մատակարարի հաշիվ-աճարման գիր ճանաչված',
        'supplier_payment_confirmed' => 'Մատակարարին վճարումը հաստատված',
        'supplier_advance_recorded' => 'Մատակարարի նախավճարը գրանցված',
        'supplier_advance_allocated' => 'Մատակարարի նախավճարը հատկացված',
        'supplier_return_recognized' => 'Մատակարարին վերադարձ ճանաչված',
        'income_recorded' => 'Եկամուտ գրանցված',
        'expense_recorded' => 'Ծախս գրանցված',
        'internal_transfer_executed' => 'Ներքին տեղափոխում գրանցված',
        'customer_refund_issued' => 'Հաճախորդի գումարի վերադարձ',
        'customer_return_restocked' => 'պահեսի վերադարձ գրանցված',
    ],

    'supplier_invoice_statuses' => [
        'draft' => 'Սևագիր',
        'submitted' => 'Ուղարկված',
        'under_review' => 'Դիտարկման տակ',
        'approved' => 'Հաստատված',
        'recognized' => 'Ճանաչված',
        'rejected' => 'Մերժված',
        'cancelled' => 'Չեղարկված',
    ],

    'supplier_payable_statuses' => [
        'open' => 'Բաց',
        'partially_settled' => 'Մասնակի փակված',
        'settled' => 'Փակված',
        'cancelled' => 'Չեղարկված',
    ],

    'supplier_payment_statuses' => [
        'draft' => 'Սևագիր',
        'pending' => 'Սպասման մեջ',
        'confirmed' => 'Հաստատված',
        'rejected' => 'Մերժված',
        'cancelled' => 'Չեղարկված',
    ],

    'grni_statuses' => [
        'open' => 'Բաց',
        'partially_invoiced' => 'Մասնակի հաշիվ-աճարման գիր կազմված',
        'fully_invoiced' => 'Ամբողջությամբ հաշիվ-աճարման գիր կազմված',
        'cancelled' => 'Չեղարկված',
    ],

    'supplier_credit_statuses' => [
        'issued' => 'Տրված',
        'partially_applied' => 'Մասնակի կիրառված',
        'fully_applied' => 'Ամբողջությամբ կիրառված',
        'refunded' => 'Վերադարձված',
        'cancelled' => 'Չեղարկված',
    ],

    'entry_statuses' => [
        'draft' => 'Սևագիր',
        'posted' => 'Գրանցված',
        'reversed' => 'Հետ կանչված',
    ],

    'period_statuses' => [
        'open' => 'Բաց',
        'closing' => 'Փակման փուլ',
        'closed' => 'Փակ',
    ],

    'period_errors' => [
        'range_out_of_range' => 'Ֆինանսական ժամանակաշրջանը չի կարող վերադառնալ 2038-01-31-ից հետո՝ հաշվառումների գրառումների դաշմանը պահվում է MySQL-ի TIMESTAMP սյունակում։',
    ],

    'source_domains' => [
        'order' => 'Պատվեր',
        'payment' => 'Վճարում',
        'refund' => 'Վերադարձ',
        'return' => 'Վերադարձված ապրանք',
        'fulfillment' => 'Կատարում',
        'goods_receipt' => 'Ապրանքի ընդունում',
        'supplier_invoice' => 'Մատակարարի հաշիվ',
        'supplier_payment' => 'Վճարում մատակարարին',
        'supplier_return' => 'Վերադարձ մատակարարին',
        'expense' => 'Ծախս',
        'cash' => 'Կանխիկ',
        'bank' => 'Բանկային',
        'transfer' => 'Փոխանցում',
        'adjustment' => 'Ուղղում',
        'opening' => 'Բացման մնացորդ',
        'manual' => 'Ձեռքով',
    ],
];
