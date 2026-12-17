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
