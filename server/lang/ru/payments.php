<?php

return [
    'intent_statuses' => [
        'created' => 'Создан',
        'authorized' => 'Авторизовано',
        'captured' => 'Списано',
        'failed' => 'Ошибка',
        'cancelled' => 'Отменено',
        'expired' => 'Срок истёк',
    ],

    'transaction_types' => [
        'authorization' => 'Авторизация',
        'capture' => 'Списание',
        'cash_collection' => 'Денежное взыскание',
        'bank_transfer_confirmation' => 'Подтверждение банковского перевода',
        'authorization_reversal' => 'Отмена авторизации',
        'refund' => 'Возврат',
        'correction' => 'Коррекция',
    ],
];
