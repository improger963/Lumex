<?php

return [
    'account_classes' => [
        'asset' => 'Актив',
        'liability' => 'Обязательство',
        'equity' => 'Собственный капитал',
        'revenue' => 'Доход',
        'cogs' => 'Себестоимость проданных товаров',
        'operating_expense' => 'Операционные расходы',
        'other_income' => 'Прочий доход',
        'other_expense' => 'Прочие расходы',
    ],

    'directions' => [
        'debit' => 'Дебет',
        'credit' => 'Кредит',
    ],

    'posting_types' => [
        'payment_received' => 'Платеж получен',
        'sale_revenue_recognized' => 'Выручка признана',
        'cost_of_goods_sold_recognized' => 'Себестоимость признана',
        'customer_advance_allocated' => 'Аванс клиента зачтён',
        'goods_receipt_recognized' => 'Приход товара признан',
        'supplier_invoice_recognized' => 'Счёт поставщика признан',
        'supplier_payment_confirmed' => 'Платёж поставщику подтверждён',
        'supplier_advance_recorded' => 'Аванс поставщику записан',
        'supplier_advance_allocated' => 'Аванс поставщику зачтён',
        'supplier_return_recognized' => 'Возврат поставщику признан',
        'income_recorded' => 'Доход записан',
        'expense_recorded' => 'Расход записан',
        'internal_transfer_executed' => 'Внутренний перевод проведён',
        'customer_refund_issued' => 'Возврат клиенту',
        'customer_return_restocked' => 'Возврат на склад',
    ],

    'supplier_invoice_statuses' => [
        'draft' => 'Черновик',
        'submitted' => 'Отправлен',
        'under_review' => 'На проверке',
        'approved' => 'Утверждён',
        'recognized' => 'Признан',
        'rejected' => 'Отклонён',
        'cancelled' => 'Отменён',
    ],

    'supplier_payable_statuses' => [
        'open' => 'Открыт',
        'partially_settled' => 'Частично погашен',
        'settled' => 'Погашен',
        'cancelled' => 'Отменён',
    ],

    'supplier_payment_statuses' => [
        'draft' => 'Черновик',
        'pending' => 'Ожидает',
        'confirmed' => 'Подтверждён',
        'rejected' => 'Отклонён',
        'cancelled' => 'Отменён',
    ],

    'grni_statuses' => [
        'open' => 'Открыт',
        'partially_invoiced' => 'Частично законтрован',
        'fully_invoiced' => 'Полностью законтрован',
        'cancelled' => 'Отменён',
    ],

    'supplier_credit_statuses' => [
        'issued' => 'Выдан',
        'partially_applied' => 'Частично применён',
        'fully_applied' => 'Полностью применён',
        'refunded' => 'Возвращён',
        'cancelled' => 'Отменён',
    ],

    'entry_statuses' => [
        'draft' => 'Черновик',
        'posted' => 'Проведено',
        'reversed' => 'Сторнировано',
    ],

    'period_statuses' => [
        'open' => 'Открыт',
        'closing' => 'Закрытие',
        'closed' => 'Закрыт',
    ],

    'period_errors' => [
        'range_out_of_range' => 'Финансовый период не может заканчиваться после 2038-01-31: журнал хранит отметку проводки в колонке TIMESTAMP.',
    ],

    'source_domains' => [
        'order' => 'Заказ',
        'payment' => 'Платёж',
        'refund' => 'Возврат платежа',
        'return' => 'Возврат товара',
        'fulfillment' => 'Отгрузка',
        'goods_receipt' => 'Приход товара',
        'supplier_invoice' => 'Счёт поставщика',
        'supplier_payment' => 'Оплата поставщику',
        'supplier_return' => 'Возврат поставщику',
        'expense' => 'Расход',
        'cash' => 'Наличные',
        'bank' => 'Банк',
        'transfer' => 'Перевод',
        'adjustment' => 'Корректировка',
        'opening' => 'Начальный остаток',
        'manual' => 'Вручную',
    ],
];
