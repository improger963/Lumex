<?php

/*
|--------------------------------------------------------------------------
| Pricing & commercial domain strings — English (framework fallback)
|--------------------------------------------------------------------------
|
| Human-readable messages for the stable machine error codes the pricing
| Actions throw (ApiExceptionRenderer keeps the `code` as the contract) plus
| the enum label maps used across admin and storefront surfaces. Armenian (hy)
| is the primary locale; this file is the safe fallback. Keys MUST stay
| identical across hy/ru/en (Backend V5 §40).
|
*/

return [

    'errors' => [
        'ALREADY_RETIRED' => 'This price list has already been retired.',
        'ALREADY_REVOKED' => 'This pricing assignment has already been revoked.',
        'BENEFIT_EXCLUSIVE' => 'Provide exactly one benefit: a percent reduction or a fixed unit price, not both.',
        'CODE_INVALID' => 'That coupon code is not valid for this order.',
        'CODE_TAKEN' => 'That coupon code is already in use.',
        'DUPLICATE_SELLABLE' => 'The same product or variant appears more than once in this request.',
        'EFFECTIVE_FROM_REQUIRED' => 'An effective start date is required before this can be published.',
        'EXPIRES_INVALID' => 'The expiry time must be later than the start time.',
        'GROUP_INVALID' => 'That customer pricing group is not recognised.',
        'LIST_NOT_AVAILABLE' => 'The selected price list is not available or is no longer active.',
        'LIST_TYPE_MISMATCH' => 'That price list type does not match the intended customer group.',
        'MODE_INVALID' => 'That bulk operation mode is not supported.',
        'NO_PRICE' => 'This row does not contain any price to import.',
        'NOT_PURCHASABLE' => 'This item is not currently purchasable at a valid price.',
        'OPERAND_INVALID' => 'The adjustment value is required and must be valid for the chosen mode.',
        'PERCENT_INVALID' => 'The percentage must be between 1 and 99.',
        'PRICE_INVALID' => 'The price must be a positive amount.',
        'QTY_INVALID' => 'The quantity must be a positive whole number.',
        'QTY_RANGE_INVALID' => 'The maximum quantity must be greater than the minimum quantity.',
        'QUOTE_NOT_FOUND' => 'That quote could not be found.',
        'RATE_INVALID' => 'The tax rate must be a valid percentage between 0 and 100.',
        'REASON_INVALID' => 'A reason is required for this change.',
        'SCOPE_INVALID' => 'The selected scope is not valid for this bulk operation.',
        'SELLABLE_INVALID' => 'The sellable type must be a product or a variant.',
        'SELLABLE_NOT_FOUND' => 'No matching product or variant was found for this reference.',
        'SKU_MISSING' => 'A SKU is required on every price row.',
        'TIER_OVERLAP' => 'That volume tier overlaps an existing ladder step for the same scope.',
        'TYPE_INVALID' => 'That price list type is not recognised.',
        'TYPE_REQUIRED' => 'A type is required before this price list can be published.',
        'WINDOW_INVALID' => 'The end of the effective window must be after its start.',
    ],

    'price_list_types' => [
        'retail' => 'Retail',
        'wholesale' => 'Wholesale',
        'vip' => 'VIP',
        'customer' => 'Customer',
    ],

    'pricing_groups' => [
        'wholesale' => 'Wholesale',
        'vip' => 'VIP',
    ],

    'history_sources' => [
        'manual' => 'Manual edit',
        'bulk' => 'Bulk operation',
        'import' => 'Import',
        'price_list' => 'Price list',
        'api' => 'API',
    ],

    'quote_purposes' => [
        'preview' => 'Preview',
        'cart' => 'Cart',
        'checkout' => 'Checkout',
    ],

    'tax_modes' => [
        'vat_inclusive' => 'VAT inclusive',
        'vat_exclusive' => 'VAT exclusive',
        'turnover' => 'Turnover tax',
        'none' => 'No tax',
    ],

    'bulk_modes' => [
        'set_price' => 'Set exact price',
        'percent_adjust' => 'Adjust by percentage',
        'fixed_adjust' => 'Adjust by fixed amount',
        'round_up' => 'Round up to lattice',
        'round_down' => 'Round down to lattice',
    ],

    'bulk_statuses' => [
        'previewed' => 'Previewed',
        'confirmed' => 'Confirmed',
        'processing' => 'Processing',
        'completed' => 'Completed',
        'failed' => 'Failed',
        'cancelled' => 'Cancelled',
    ],

    'import' => [
        'reason' => 'Price import',
    ],

    'export' => [
        'filename' => 'lumex-prices',
    ],

];
