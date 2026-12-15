<?php

/*
|--------------------------------------------------------------------------
| Procurement domain strings — Armenian (primary locale)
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
        'SUPPLIER_NAME_REQUIRED' => 'Մատակարարի անունը պարտադիր է։',
        'SUPPLIER_NAME_TAKEN' => 'Այս անունով մատակարար արդեն կա։',
        'SUPPLIER_TAX_ID_TAKEN' => 'Այս հարկային/գրանցման համարն արդեն ամրագրված է մեկ այլ մատակարարի։',
        'SUPPLIER_HAS_HISTORY' => 'Այս մատակարարն ունի գնումների պատմություն և կարող է միայն անջատվել, ոչ թե ջնջվել։',
        'SUPPLIER_HAS_PRODUCTS' => 'Այս մատակարարը դեռ կապված ապրանքներ ունի։ Ջնջելուց առաջ առանձնացրեք դրանք։',
        // Purchase orders (§16).
        'PO_LINES_REQUIRED' => 'Գնման պատվերը պետք է ունենա գոնե մեկ դիրք։',
        'PO_LINE_NOT_FOUND' => 'Պատվերի դիրքերից մեկը չհաջողվեց գտնել։',
        'PO_LINE_PRICE_REQUIRED' => 'Յուրաքանչյուր դիրքի համար անհրաժեշտ է հստակ կամ գրանցված մատակարարի գին; այն չի հորինվել։',
        'INVALID_PRICE' => 'Միավորի գինը պետք է ոչ բացասական թիվ լինի։',
        'DISCOUNT_OVER_SUBTOTAL' => 'Զեղչը չի կարող գերազանցել պատվերի գումարը։',
        'NEGATIVE_TOTAL' => 'Ստացված պատվերի գումարը չի կարող բացասական լինել։',
        'PO_LOCKED' => 'Այս գնման պատվերը հաստատված է և սառեցված; խմբագրումն այլևս հնարավոր չէ։',
        'PO_NOT_RECEIVABLE' => 'Ապրանքը կարելի է ընդունել միայն հաստատված կամ պատվիրված գնման պատվերի հիման վրա։',
        'INVALID_EXCHANGE_RATE' => 'Փոխարժեքը պետք է դրական թիվ լինի։',
        // Goods receipts (§17).
        'RECEIPT_QTY_INVALID' => 'Ընդունման քանակը պետք է ոչ բացասական թիվ լինի։',
        'OVER_RECEIPT' => 'Հնարավոր չէ ընդունել սպասվող պատվիրված քանակից շատ։',
        // Supplier returns (§18).
        'RETURN_LINES_REQUIRED' => 'Մատակարար վերադարձը պետք է ունենա գոնե մեկ դիրք։',
        'RETURN_NOT_ELIGIBLE' => 'Այս ապրանքը մատակարար վերադարձի չի ենթակա։',
        'RETURN_OVER_ELIGIBLE' => 'Հնարավոր չէ վերադարձնել որակյալ ընդունված քանակից շատ։',
    ],

    'purchase_order_statuses' => [
        'draft' => 'Սևագիր',
        'pending_approval' => 'Սպասում է հաստատման',
        'approved' => 'Հաստատված',
        'ordered' => 'Պատվիրված',
        'partially_received' => 'Մասնակի ընդունված',
        'received' => 'Ընդունված',
        'cancelled' => 'Չեղարկված',
        'closed' => 'Փակված',
    ],

    'receipt_statuses' => [
        'posted' => 'Գրանցված',
        'cancelled' => 'Չեղարկված',
    ],

    'supplier_return_statuses' => [
        'issued' => 'Թողարկված',
        'cancelled' => 'Չեղարկված',
    ],

    'receipts' => [
        'cancelled' => 'Ապրանքի ընդունումը չեղարկվել է',
        'rejected_default' => 'Մերժվել է ընդունման ժամանակ',
    ],

    'returns' => [
        'cancelled' => 'Մատակարար վերադարձը չեղարկվել է',
    ],

];
