<?php

/*
|--------------------------------------------------------------------------
| Checkout domain strings — English (reference)
|--------------------------------------------------------------------------
|
| Human messages for machine error codes thrown by CheckoutEngine and
| PlaceOrder (Backend V6 §11-§17). Keys must stay identical across en/hy/ru
| (§44). Delivery/payment boundaries are honest: an unavailable promise or an
| online-only provider is reported, never faked (§12/§13).
|
*/

return [

    'errors' => [
        'GUEST_NOT_ALLOWED' => 'Guest checkout is not available. Please sign in to continue.',
        'FORBIDDEN' => 'This checkout belongs to a different shopper.',
        'DELIVERY_METHOD_INVALID' => 'The selected delivery method is not available.',
        'PAYMENT_METHOD_INVALID' => 'The selected payment method is not available right now.',
        'ADDRESS_NOT_FOUND' => 'That saved address could not be found.',
        'ADDRESS_FORBIDDEN' => 'That saved address belongs to a different account.',
        'CART_EMPTY' => 'Your cart has no purchasable items.',
        'BELOW_MINIMUM' => 'Your order is below the minimum amount for checkout.',
        'ALREADY_PLACED' => 'This checkout has already been completed.',
        'CHECKOUT_EXPIRED' => 'This checkout session has expired. Please start a new one.',
        'IDEMPOTENCY_REQUIRED' => 'An idempotency key is required to place an order.',
        'IDEMPOTENCY_CONFLICT' => 'That idempotency key was already used for a different request.',
        'CONFIRMATION_REQUIRED' => 'Prices or availability changed since your last review. Please confirm the updated total.',
        'COUPON_AUTH_REQUIRED' => 'Please sign in to apply this coupon to your order.',
        'COUPON_NOT_ELIGIBLE' => 'This coupon can no longer be applied to your order.',
        'OUT_OF_STOCK' => 'One or more items are no longer available in the requested quantity.',
        'DELIVERY_ADDRESS_REQUIRED' => 'A delivery address is required for the selected delivery method.',
        'QUOTE_STALE' => 'The quoted prices changed since your review. Please review the order again before committing.',
    ],

];
