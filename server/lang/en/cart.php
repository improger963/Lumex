<?php

/*
|--------------------------------------------------------------------------
| Cart domain strings — English (reference)
|--------------------------------------------------------------------------
|
| Human messages for machine error codes thrown by CartEngine (Backend V6
| §04-§09). Keys must stay identical across en/hy/ru (§44). Sellable and
| pricing failures reuse the inventory/pricing namespaces.
|
*/

return [

    'errors' => [
        'FORBIDDEN' => 'This cart belongs to a different shopper.',
        'ITEM_NOT_FOUND' => 'That cart line no longer exists.',
        'ZERO_QUANTITY' => 'Quantity must be greater than zero.',
        'NOT_PUBLISHED' => 'This item can no longer be purchased.',
        'INVALID_QUANTITY' => 'The requested quantity is not valid for this item.',
        'INVALID_SELLABLE' => 'The item type must be a product or a variant.',
        'CART_EMPTY' => 'Your cart is empty.',
        'CART_EXPIRED' => 'Your cart has expired.',
    ],

];
