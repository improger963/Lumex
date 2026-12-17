<?php

/*
|--------------------------------------------------------------------------
| Order domain strings — English (reference)
|--------------------------------------------------------------------------
|
| Machine error codes from the order lifecycle Actions plus the four
| independent state-dimension labels (Backend V6 §21-§28). Keys are identical
| across en/hy/ru (§44); label sub-keys match the enum case values exactly.
|
*/

return [

    'errors' => [
        'VERSION_CONFLICT' => 'This order changed while you were editing it. Please reload and try again.',
        'ALREADY_IN_STATE' => 'The order is already in that state.',
        'INVALID_TRANSITION' => 'That status change is not allowed for this order.',
        'CANNOT_CANCEL' => 'This order can no longer be cancelled.',
        'CANNOT_FULFILL' => 'This order is closed and can no longer be fulfilled.',
        'NOT_RESERVED' => 'The stock for this order is no longer reserved.',
        'CANNOT_AMEND' => 'This order can no longer be amended.',
        'COMMERCIAL_AMEND_REQUIRED' => 'Quantity or price changes require a formal re-quote, not an amendment.',
    ],

    'order_statuses' => [
        'pending' => 'Pending',
        'confirmed' => 'Confirmed',
        'processing' => 'Processing',
        'preparing' => 'Preparing',
        'ready_for_pickup' => 'Ready for pickup',
        'shipped' => 'Shipped',
        'delivered' => 'Delivered',
        'completed' => 'Completed',
        'cancelled' => 'Cancelled',
    ],

    'payment_statuses' => [
        'unpaid' => 'Unpaid',
        'pending' => 'Pending payment',
        'authorized' => 'Authorized',
        'partially_paid' => 'Partially paid',
        'paid' => 'Paid',
        'expired' => 'Expired',
        'partially_refunded' => 'Partially refunded',
        'refunded' => 'Refunded',
    ],

    'fulfillment_statuses' => [
        'unfulfilled' => 'Not fulfilled',
        'partially_fulfilled' => 'Partially fulfilled',
        'fulfilled' => 'Fulfilled',
    ],

    'delivery_statuses' => [
        'none' => 'Not applicable',
        'scheduled' => 'Scheduled',
        'dispatched' => 'Dispatched',
        'delivered' => 'Delivered',
        'returned' => 'Returned',
    ],

];
