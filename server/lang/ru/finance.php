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
