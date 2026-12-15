<?php

/*
|--------------------------------------------------------------------------
| Procurement domain strings — Russian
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
        'SUPPLIER_NAME_REQUIRED' => 'Название поставщика обязательно.',
        'SUPPLIER_NAME_TAKEN' => 'Поставщик с таким названием уже существует.',
        'SUPPLIER_TAX_ID_TAKEN' => 'Этот налоговый/регистрационный номер уже назначен другому поставщику.',
        'SUPPLIER_HAS_HISTORY' => 'У поставщика есть история закупок; его можно только деактивировать, но не удалить.',
        'SUPPLIER_HAS_PRODUCTS' => 'С поставщиком всё ещё связаны товары. Отвяжите их перед удалением.',
        // Purchase orders (§16).
        'PO_LINES_REQUIRED' => 'Заказ поставщику должен содержать хотя бы одну позицию.',
        'PO_LINE_NOT_FOUND' => 'Одна из позиций заказа не найдена.',
        'PO_LINE_PRICE_REQUIRED' => 'Для каждой позиции нужна явная или учтённая цена поставщика; цена не придумана.',
        'INVALID_PRICE' => 'Цена за единицу должна быть неотрицательным числом.',
        'DISCOUNT_OVER_SUBTOTAL' => 'Скидка не может превышать сумму заказа.',
        'NEGATIVE_TOTAL' => 'Итоговая сумма заказа не может быть отрицательной.',
        'PO_LOCKED' => 'Заказ утверждён и заморожен; редактирование невозможно.',
        'PO_NOT_RECEIVABLE' => 'Товар можно принимать только по утверждённому или отправленному заказу.',
        'INVALID_EXCHANGE_RATE' => 'Валютный курс должен быть положительным числом.',
        // Goods receipts (§17).
        'RECEIPT_QTY_INVALID' => 'Количество приёмки должно быть неотрицательным числом.',
        'OVER_RECEIPT' => 'Нельзя принять больше ожидаемого заказанного количества.',
        // Supplier returns (§18).
        'RETURN_LINES_REQUIRED' => 'Возврат поставщику должен содержать хотя бы одну позицию.',
        'RETURN_NOT_ELIGIBLE' => 'Этот товар не подлежит возврату поставщику.',
        'RETURN_OVER_ELIGIBLE' => 'Нельзя вернуть больше доступного для возврата количества.',
    ],

    'purchase_order_statuses' => [
        'draft' => 'Черновик',
        'pending_approval' => 'Ожидает утверждения',
        'approved' => 'Утверждён',
        'ordered' => 'Отправлен поставщику',
        'partially_received' => 'Принят частично',
        'received' => 'Принят',
        'cancelled' => 'Отменён',
        'closed' => 'Закрыт',
    ],

    'receipt_statuses' => [
        'posted' => 'Проведён',
        'cancelled' => 'Отменён',
    ],

    'supplier_return_statuses' => [
        'issued' => 'Оформлен',
        'cancelled' => 'Отменён',
    ],

    'receipts' => [
        'cancelled' => 'Приёмка товара отменена',
        'rejected_default' => 'Отклонено при приёмке',
    ],

    'returns' => [
        'cancelled' => 'Возврат поставщику отменён',
    ],

];
