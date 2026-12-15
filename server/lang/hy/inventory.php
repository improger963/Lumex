<?php

/*
|--------------------------------------------------------------------------
| Inventory domain strings — Armenian (primary locale)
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
        'SELLABLE_NOT_FOUND' => 'Ապրանքային մնացորդը չի գտնվել։',
        'INVALID_SELLABLE' => 'Մնացորդները կարելի է վարել միայն առանց տարբերակների ապրանքի կամ մեկ տարբերակի համար։',
        'PRODUCT_HAS_VARIANTS' => 'Այս ապրանքն ունի տարբերակներ; հաշվեք մնացորդներն ըստ առանձին տարբերակների։',
        // Quantity / unit rules (§06 / §07).
        'ZERO_QUANTITY' => 'Քանակը պետք է զրոյից մեծ լինի։',
        'NEGATIVE_QUANTITY' => 'Քանակը չի կարող բացասական լինել։',
        'FRACTIONAL_NOT_ALLOWED' => 'Այս ապրանքը վաճառվում է ամբողջական միավորներով; կոտրվածքային քանակները թույլատրված չեն։',
        'NEGATIVE_STOCK' => 'Մնացորդը չի կարող բացասական դառնալ։',
        'NEGATIVE_RESERVATION' => 'Ամրագրված քանակը չի կարող բացասական դառնալ։',
        'INSUFFICIENT_STOCK' => 'Այս գործողության համար բավարար հասանելի մնացորդ չկա։',
        // Adjustments (§11).
        'INVALID_ADJUSTMENT_REASON' => 'Ընտրեք ուղղման ճիշտ պատճառ։',
        'ADJUSTMENT_NOTE_REQUIRED' => '«Այլ» պատճառի դեպքում գրառումը պարտադիր է։',
        'COST_FORBIDDEN' => 'Դուք իրավունք չունեք սահմանելու կամ տեսնելու ինքնարժեքը։',
        'INVALID_UNIT_COST' => 'Միավորի ինքնարժեքը պետք է ոչ բացասական թիվ լինի։',
        'NOT_REVERSIBLE' => 'Այս գործողությունն այլևս հնարավոր չէ հետ դարձնել։',
        // Warehouses (§10).
        'WAREHOUSE_NOT_FOUND' => 'Ընտրված պահեստը չի գտնվել։',
        'WAREHOUSE_INACTIVE' => 'Այս պահեստը այլևս ակտիվ չէ։',
        'WAREHOUSE_CODE_REQUIRED' => 'Պահեստի կոդը պարտադիր է։',
        'WAREHOUSE_CODE_TAKEN' => 'Այս պահեստի կոդն արդեն օգտագործվում է։',
        'DEFAULT_WAREHOUSE_DELETE' => 'Հիմնական պահեստը չի կարող ջնջվել։ Նախ հիմնական նշեք այլ պահեստ։',
        // Transfers (§12).
        'SAME_WAREHOUSE' => 'Տեղափոխումը պետք է լինի երկու տարբեր պահեստների միջև։',
        'TRANSFER_LINES_REQUIRED' => 'Ավելացրեք գոնե մեկ դիրք տեղափոխման մեջ։',
        'DISPATCH_OVER_REQUESTED' => 'Հնարավոր չէ ուղարկել պահանջվածից շատ։',
        'NOTHING_TO_DISPATCH' => 'Այս տեղափոխման մեջ ուղարկելու ոչինչ չկա։',
        'NOTHING_TO_RECEIVE' => 'Այս տեղափոխման մեջ ընդունելու ոչինչ չկա։',
        // Counts (§13).
        'INVALID_COUNT_SCOPE' => 'Ինվենտարիզացիայի ծավալը պետք է լինի «full» կամ «selected»։',
        'COUNT_LINES_REQUIRED' => 'Ուղարկելուց առաջ ավելացրեք գոնե մեկ հաշվարկված դիրք։',
        'COUNT_LINE_UNKNOWN' => 'Հաշվարկված դիրքերից մեկը վերաբերյալ չէ այս ինվենտարիզացիային։',
        // Reservations (§10).
        'INVALID_RESERVATION_TRANSITION' => 'Ամրագրման այդ վիճակի փոփոխությունը թույլատրված չէ։',
        // Receipts (§17).
        'RECEIPT_LINES_REQUIRED' => 'Ավելացրեք գոնե մեկ ընդունման տող։',
        'RECEIPT_LINE_UNKNOWN' => 'Ընդունման տողերից մեկը չի համապատասխանում պատվերի դիրքին։',
        'RECEIPT_OVER_REMAINING' => 'Հնարավոր չէ ընդունել մնացած սպասվող քանակից շատ։',
        // Shared lifecycle / concurrency (§09).
        'TRANSITION_NOT_ALLOWED' => 'Վիճակի այդ փոփոխությունը թույլատրված չէ ընթացիկ վիճակից։',
        'VERSION_CONFLICT' => 'Այս գրառումը փոխել է ուրիշը։ Թարմացրեք և փորձեք կրկին։',
        // Imports (§27).
        'IMPORT_SKU_REQUIRED' => 'Յուրաքանչյուր տող պետք է պարունակի ապրանքի կամ տարբերակի SKU։',
        'IMPORT_SELLABLE_NOT_FOUND' => 'Ոչ մի մնացորդ չի համընկնում «:sku» SKU-ի հետ։ Սկզբում ստեղծեք ապրանքը — ներմուծումը չի հորինում այն։',
        'IMPORT_QTY_REQUIRED' => 'Յուրաքանչյուր տողի համար անհրաժեշտ է դրական սկզբնական քանակ։',
        'IMPORT_WAREHOUSE_NOT_FOUND' => 'Հնարավոր չեղավ որոշել այս տողի պահեստը։',
        'IMPORT_DUPLICATE_ROW' => 'Այս ապրանքն ու պահեստն արդեն հանդիպել են :row համարի տողում։',
        'IMPORT_TOO_LARGE' => 'Ներմուծումը գերազանցում է :max տողի առավելագույնը։',
    ],

    'movement_types' => [
        'opening' => 'Սկզբնական մնացորդ',
        'goods_receipt' => 'Ապրանքի ընդունում',
        'stock_issue' => 'Դուրսագրում պահեստից',
        'adjustment_in' => 'Դրական ուղղում',
        'adjustment_out' => 'Բացասական ուղղում',
        'transfer_dispatch' => 'Տեղափոխման ուղարկում',
        'transfer_receipt' => 'Տեղափոխման ընդունում',
        'customer_return' => 'Վերադարձ հաճախորդից',
        'supplier_return' => 'Վերադարձ մատակարարին',
        'reservation_created' => 'Ամրագրում ստեղծվել է',
        'reservation_released' => 'Ամրագրում հանվել է',
        'reservation_consumed' => 'Ամրագրում գրանվել է',
    ],

    'adjustment_reasons' => [
        'opening' => 'Սկզբնական մնացորդ',
        'damaged' => 'Վնասված ապրանք',
        'lost' => 'Կորած ապրանք',
        'correction' => 'Մնացորդների ուղղում',
        'restock' => 'Լրացում',
        'count' => 'Ինվենտարիզացիայի ուղղում',
        'other' => 'Այլ',
    ],

    'transfer_statuses' => [
        'draft' => 'Սևագիր',
        'approved' => 'Հաստատված',
        'dispatched' => 'Ուղարկված',
        'partially_received' => 'Մասնակի ընդունված',
        'received' => 'Ընդունված',
        'cancelled' => 'Չեղարկված',
    ],

    'count_statuses' => [
        'draft' => 'Սևագիր',
        'in_progress' => 'Ընթացքի մեջ',
        'pending_approval' => 'Սպասում է հաստատման',
        'completed' => 'Ավարտված',
        'cancelled' => 'Չեղարկված',
    ],

    'reservation_statuses' => [
        'active' => 'Ակտիվ',
        'released' => 'Հանված',
        'consumed' => 'Գրանված',
        'expired' => 'Ժամկետանց',
    ],

    'counts' => [
        'approved_difference' => 'Ինվենտարիզացիայի արդյունքների ուղղում՝ :reference',
    ],

];
