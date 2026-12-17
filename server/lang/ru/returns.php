<?php

return [
    'statuses' => [
        'pending_review' => 'Ожидает рассмотрения',
        'approved' => 'Одобрено',
        'partially_approved' => 'Частично одобрено',
        'rejected' => 'Отклонено',
        'awaiting_receipt' => 'Ожидает получения',
        'received' => 'Получено',
        'under_inspection' => 'На проверке',
        'refund_pending' => 'Возврат ожидается',
        'completed' => 'Завершено',
        'cancelled' => 'Отменено',
    ],

    'types' => [
        'commercial' => 'Коммерческий возврат',
        'defective' => 'Брак',
        'damaged_delivery' => 'Повреждено при доставке',
        'incorrect_product' => 'Неверный товар',
        'warranty' => 'Гарантия',
    ],

    'dispositions' => [
        'resellable' => 'Пригодно для продажи',
        'damaged' => 'Повреждено',
        'defective' => 'Брак',
        'quarantine' => 'Карантин',
        'supplier_return' => 'Возврат поставщику',
        'disposal' => 'Утилизация',
    ],

    'refunds' => [
        'requested' => 'Запрошено',
        'approved' => 'Одобрено',
        'pending_execution' => 'Ожидает исполнения',
        'processing' => 'В обработке',
        'succeeded' => 'Успешно',
        'failed' => 'Ошибка',
        'cancelled' => 'Отменено',
    ],
];
