<?php

/*
|--------------------------------------------------------------------------
| Promotions & coupons domain strings — English (framework fallback)
|--------------------------------------------------------------------------
|
| Human-readable messages for the stable machine error codes the promotion and
| coupon Actions throw, plus the enum label maps used by the unified admin
| screens and storefront. Armenian (hy) is the primary locale; this file is the
| safe fallback. Keys MUST stay identical across hy/ru/en (Backend V5 §40).
|
*/

return [

    'errors' => [
        'ACTION_INVALID' => 'That lifecycle action is not recognised.',
        'ALREADY_ARCHIVED' => 'This promotion has already been archived.',
        'AMOUNT_INVALID' => 'The benefit amount must be a positive value.',
        'BENEFIT_EXCLUSIVE' => 'Provide exactly one benefit type for this rule.',
        'BENEFIT_INVALID' => 'One or more benefit definitions are not valid.',
        'BENEFIT_REQUIRED' => 'At least one benefit must be configured.',
        'CODE_REQUIRED' => 'A coupon code is required.',
        'CODE_TAKEN' => 'That coupon code is already in use.',
        'CONDITION_INVALID' => 'One or more condition definitions are not valid.',
        'CONTENT_REQUIRED' => 'Add a title or description before this promotion can be scheduled.',
        'COUPON_ALREADY_CONSUMED' => 'This coupon reservation has already been redeemed.',
        'COUPON_EXHAUSTED' => 'This coupon has reached its total usage limit.',
        'COUPON_FIRST_ORDER' => 'This coupon is only valid on a first order.',
        'COUPON_HOLD_LAPSED' => 'The coupon reservation has expired; please try again.',
        'COUPON_IN_USE' => 'This coupon is already applied to an open reservation.',
        'COUPON_LINKED' => 'This coupon is linked to a promotion and must be edited there.',
        'COUPON_NOT_ELIGIBLE' => 'This coupon is not eligible for the current cart.',
        'COUPON_USER_LIMIT' => 'You have already used this coupon the maximum number of times.',
        'GROUP_INVALID' => 'That customer group is not recognised.',
        'IDEMPOTENCY_CONFLICT' => 'A request with this idempotency key was already processed with different data.',
        'IS_DAILY_OFFER' => 'Daily offers are managed from the daily-offer screen, not the promotion list.',
        'LIMIT_INVALID' => 'The usage limit must be a positive whole number.',
        'NOT_A_DAILY_OFFER' => 'This promotion is not flagged as a daily offer.',
        'PERCENT_INVALID' => 'The percentage must be between 1 and 100.',
        'PRICE_INVALID' => 'The price must be a positive amount.',
        'PROMOTION_ACTIVE' => 'This promotion is active and cannot be deleted; archive it instead.',
        'PROMOTION_LINK_REQUIRED' => 'A linked promotion is required for this coupon benefit.',
        'QTY_INVALID' => 'The quantity threshold must be a positive whole number.',
        'QUOTE_MISMATCH' => 'The quote no longer matches the reservation; please reprice.',
        'REASON_INVALID' => 'A reason is required for this change.',
        'RULES_INCOMPLETE' => 'The promotion rules are incomplete and cannot be activated.',
        'SELLABLE_INVALID' => 'The sellable type must be a product or a variant.',
        'SELLABLE_NOT_FOUND' => 'No matching product or variant was found for this reference.',
        'STATUS_INVALID' => 'That promotion status is not recognised.',
        'TARGET_INVALID' => 'One or more target definitions are not valid.',
        'TARGET_NOT_FOUND' => 'A referenced target no longer exists.',
        'TRANSITION_INVALID' => 'That status change is not allowed from the current state.',
        'WINDOW_EXPIRED' => 'The effective window has already ended.',
        'WINDOW_INVALID' => 'The end of the effective window must be after its start.',
        'WINDOW_REQUIRED' => 'A scheduled promotion needs both a start and an end time.',
        'WINDOW_TOO_LONG' => 'The effective window is longer than the allowed maximum.',
    ],

    'promotion_statuses' => [
        'draft' => 'Draft',
        'scheduled' => 'Scheduled',
        'active' => 'Active',
        'paused' => 'Paused',
        'expired' => 'Expired',
        'archived' => 'Archived',
    ],

    'benefit_types' => [
        'percent' => 'Percent off',
        'fixed' => 'Fixed amount off',
        'sale_price' => 'Sale price',
        'subtotal_reduction' => 'Subtotal reduction',
        'free_shipping' => 'Free shipping',
    ],

    'condition_types' => [
        'min_quantity' => 'Minimum quantity',
        'min_eligible_subtotal' => 'Minimum eligible subtotal',
        'requires_coupon' => 'Requires coupon',
        'customer_group' => 'Customer group',
    ],

    'target_types' => [
        'product' => 'Product',
        'variant' => 'Variant',
        'category' => 'Category',
        'brand' => 'Brand',
        'customer_group' => 'Customer group',
    ],

    'coupon_benefit_types' => [
        'percent' => 'Percent off',
        'fixed' => 'Fixed amount off',
        'free_shipping' => 'Free shipping',
        'promotion' => 'Linked promotion',
    ],

    'reservation_statuses' => [
        'reserved' => 'Reserved',
        'consumed' => 'Consumed',
        'released' => 'Released',
        'expired' => 'Expired',
    ],

];
