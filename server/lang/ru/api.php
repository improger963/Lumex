<?php

/*
|--------------------------------------------------------------------------
| API error messages — Russian (secondary locale)
|--------------------------------------------------------------------------
|
| Keyed by the stable machine-readable error code. The frontend keeps its
| own presentation copy; these strings are backend system messages only.
|
*/

return [
    'errors' => [
        'BAD_REQUEST' => 'Запрос имеет некорректный формат.',
        'UNAUTHENTICATED' => 'Требуется аутентификация.',
        'FORBIDDEN' => 'Это действие не разрешено.',
        'NOT_FOUND' => 'Запрошенный ресурс не найден.',
        'METHOD_NOT_ALLOWED' => 'Этот метод не допускается для данного адреса.',
        'CONFLICT' => 'Ресурс конфликтует с текущим состоянием.',
        'PAYLOAD_TOO_LARGE' => 'Тело запроса превышает допустимый размер.',
        'CSRF_TOKEN_MISMATCH' => 'CSRF-токен отсутствует или недействителен.',
        'VALIDATION_ERROR' => 'Отправленные данные недействительны.',
        'RATE_LIMITED' => 'Слишком много запросов. Повторите попытку позже.',
        'SERVICE_UNAVAILABLE' => 'Сервис временно недоступен.',
        'INTERNAL_ERROR' => 'Произошла непредвиденная ошибка.',
    ],
];
