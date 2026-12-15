<?php

/*
|--------------------------------------------------------------------------
| Inventory domain strings — Russian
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
        'SELLABLE_NOT_FOUND' => 'Товарный остаток не найден.',
        'INVALID_SELLABLE' => 'Остатки можно вести только для товара без вариаций или для одной вариации.',
        'PRODUCT_HAS_VARIANTS' => 'У этого товара есть вариации; учитывайте остатки по отдельным вариациям.',
        // Quantity / unit rules (§06 / §07).
        'ZERO_QUANTITY' => 'Количество должно быть больше нуля.',
        'NEGATIVE_QUANTITY' => 'Количество не может быть отрицательным.',
        'FRACTIONAL_NOT_ALLOWED' => 'Этот товар продаётся целыми единицами; дробные количества недопустимы.',
        'NEGATIVE_STOCK' => 'Остаток на складе не может стать отрицательным.',
        'NEGATIVE_RESERVATION' => 'Забронированное количество не может стать отрицательным.',
        'INSUFFICIENT_STOCK' => 'Недостаточно доступного остатка для этой операции.',
        // Adjustments (§11).
        'INVALID_ADJUSTMENT_REASON' => 'Выберите допустимую причину корректировки.',
        'ADJUSTMENT_NOTE_REQUIRED' => 'Для причины «Другое» обязательна заметка.',
        'COST_FORBIDDEN' => 'У вас нет прав на установку или просмотр себестоимости.',
        'INVALID_UNIT_COST' => 'Себестоимость единицы должна быть неотрицательным числом.',
        'NOT_REVERSIBLE' => 'Эту операцию больше нельзя отменить.',
        // Warehouses (§10).
        'WAREHOUSE_NOT_FOUND' => 'Выбранный склад не найден.',
        'WAREHOUSE_INACTIVE' => 'Этот склад больше не активен.',
        'WAREHOUSE_CODE_REQUIRED' => 'Код склада обязателен.',
        'WAREHOUSE_CODE_TAKEN' => 'Этот код склада уже используется.',
        'DEFAULT_WAREHOUSE_DELETE' => 'Основной склад нельзя удалить. Сначала назначьте основным другой склад.',
        // Transfers (§12).
        'SAME_WAREHOUSE' => 'Перемещение должно быть между двумя разными складами.',
        'TRANSFER_LINES_REQUIRED' => 'Добавьте хотя бы одну позицию в перемещение.',
        'DISPATCH_OVER_REQUESTED' => 'Нельзя отгрузить больше запрошенного количества.',
        'NOTHING_TO_DISPATCH' => 'В этом перемещении нечего отгружать.',
        'NOTHING_TO_RECEIVE' => 'В этом перемещении нечего принимать.',
        // Counts (§13).
        'INVALID_COUNT_SCOPE' => 'Область инвентаризации должна быть «full» или «selected».',
        'COUNT_LINES_REQUIRED' => 'Добавьте хотя бы одну посчитанную позицию перед отправкой.',
        'COUNT_LINE_UNKNOWN' => 'Одна из посчитанных позиций не относится к этой инвентаризации.',
        // Reservations (§10).
        'INVALID_RESERVATION_TRANSITION' => 'Такое изменение статуса брони недопустимо.',
        // Receipts (§17).
        'RECEIPT_LINES_REQUIRED' => 'Добавьте хотя бы одну строку приёмки.',
        'RECEIPT_LINE_UNKNOWN' => 'Одна из строк приёмки не соответствует позиции заказа.',
        'RECEIPT_OVER_REMAINING' => 'Нельзя принять больше оставшегося ожидаемого количества.',
        // Shared lifecycle / concurrency (§09).
        'TRANSITION_NOT_ALLOWED' => 'Такое изменение статуса недопустимо из текущего состояния.',
        'VERSION_CONFLICT' => 'Эту запись изменил кто-то другой. Обновите и попробуйте снова.',
        // Imports (§27).
        'IMPORT_SKU_REQUIRED' => 'Каждая строка должна содержать SKU товара или вариации.',
        'IMPORT_SELLABLE_NOT_FOUND' => 'Ни один остаток не совпадает с SKU «:sku». Сначала создайте товар — импорт не придумывает его.',
        'IMPORT_QTY_REQUIRED' => 'Для каждой строки необходимо положительное начальное количество.',
        'IMPORT_WAREHOUSE_NOT_FOUND' => 'Не удалось определить склад для этой строки.',
        'IMPORT_DUPLICATE_ROW' => 'Этот товар и склад уже встречались в строке :row.',
        'IMPORT_TOO_LARGE' => 'Импорт превышает максимум в :max строк.',
    ],

    'movement_types' => [
        'opening' => 'Начальный остаток',
        'goods_receipt' => 'Приёмка товара',
        'stock_issue' => 'Отгрузка со склада',
        'adjustment_in' => 'Положительная корректировка',
        'adjustment_out' => 'Отрицательная корректировка',
        'transfer_dispatch' => 'Отгрузка перемещения',
        'transfer_receipt' => 'Приём перемещения',
        'customer_return' => 'Возврат от клиента',
        'supplier_return' => 'Возврат поставщику',
        'reservation_created' => 'Бронь создана',
        'reservation_released' => 'Бронь снята',
        'reservation_consumed' => 'Бронь списана',
    ],

    'adjustment_reasons' => [
        'opening' => 'Начальный остаток',
        'damaged' => 'Повреждённый товар',
        'lost' => 'Потерянный товар',
        'correction' => 'Корректировка остатков',
        'restock' => 'Пополнение',
        'count' => 'Корректировка по инвентаризации',
        'other' => 'Другое',
    ],

    'transfer_statuses' => [
        'draft' => 'Черновик',
        'approved' => 'Утверждено',
        'dispatched' => 'Отгружено',
        'partially_received' => 'Принято частично',
        'received' => 'Принято',
        'cancelled' => 'Отменено',
    ],

    'count_statuses' => [
        'draft' => 'Черновик',
        'in_progress' => 'В процессе',
        'pending_approval' => 'Ожидает утверждения',
        'completed' => 'Завершено',
        'cancelled' => 'Отменено',
    ],

    'reservation_statuses' => [
        'active' => 'Активна',
        'released' => 'Снята',
        'consumed' => 'Списана',
        'expired' => 'Истекла',
    ],

    'counts' => [
        'approved_difference' => 'Корректировка по итогам инвентаризации :reference',
    ],

];
