<?php

return [
    'methods' => [
        'yerevan_courier' => 'Курьер по Еревану',
        'regions_courier' => 'Курьер по областям',
        'pickup' => 'Самовывоз',
    ],

    'statuses' => [
        'pending' => 'В ожидании',
        'preparing' => 'Подготовка',
        'ready' => 'Готово',
        'dispatched' => 'Отправлено',
        'in_transit' => 'В пути',
        'out_for_delivery' => 'На доставке',
        'delivered' => 'Доставлено',
        'delivery_failed' => 'Доставка не состоялась',
        'returned' => 'Возвращено',
        'cancelled' => 'Отменено',
    ],

    'quotes' => [
        'free' => 'Бесплатно',
        'fee' => 'Плата',
        'estimated_date' => 'Предполагаемая дата',
        'delivery_window' => 'Окно доставки',
    ],
];
