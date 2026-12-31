<?php

/*
|--------------------------------------------------------------------------
| Catalog domain strings — English (framework fallback)
|--------------------------------------------------------------------------
|
| Two groups: (1) human-readable messages for the stable machine error codes
| the Actions throw (ApiExceptionRenderer keeps the `code` as the contract);
| (2) attribute-value validation messages consumed by AttributeValueResolver.
| Armenian (hy) is the primary locale and drives the storefront; this file is
| the safe fallback. Keys MUST stay identical across hy/ru/en (§28).
|
*/

return [

    'errors' => [
        'SLUG_TAKEN' => 'That slug is already in use — it belongs to an existing or archived brand.',
        'CATEGORY_SLUG_TAKEN' => 'That slug is already in use — it belongs to an existing or archived category. Restore the archived category or pick another slug.',
        'BRAND_NAME_TAKEN' => 'A brand with this name already exists (it may be unpublished or archived). Edit the existing record or restore it instead of creating a duplicate.',
        'ATTRIBUTE_CODE_TAKEN' => 'That attribute code is already in use.',
        'NOT_ARCHIVED' => 'This record is not archived.',
        'BRAND_ARCHIVED' => 'This brand is archived. Restore it before changing its active/published state.',
        'BRAND_PURGE_BLOCKED' => 'This brand cannot be permanently deleted while products (including archived ones) still use it. Move or delete those products first.',
        'CATEGORY_ARCHIVED' => 'This category is archived. Restore it before changing its active/published state.',
        'CATEGORY_PURGE_BLOCKED' => 'This category cannot be permanently deleted while products or sub-categories (including archived ones) still reference it. Reassign or delete them first.',
        'SKU_TAKEN' => 'That SKU is already assigned to another product — it may be an archived one.',
        'MAX_DEPTH' => 'Categories cannot be nested deeper than the allowed maximum.',
        'INVALID_PARENT' => 'The selected parent category is not valid.',
        'CIRCULAR' => 'A category cannot be its own descendant.',
        'CATEGORY_IN_USE' => 'This category still has products. Reassign or archive them first.',
        'VERSION_CONFLICT' => 'This record was changed by someone else. Reload and try again.',
        'NOT_FOUND' => 'The requested catalog record was not found.',
        'DUPLICATE_VARIANT' => 'That variant combination already exists for this product.',
        'BARCODE_TAKEN' => 'That barcode is already assigned to another product or variant — one barcode must never mean two sellable items.',
        'CONVERSION_SELF_PARENT' => 'A product cannot become a variant of itself.',
        'CONVERSION_PARENT_NOT_FOUND' => 'The selected parent product was not found.',
        'CONVERSION_PARENT_ARCHIVED' => 'The selected parent product is archived. Restore it or pick another parent.',
        'CONVERSION_PARENT_IS_VARIANT' => 'The selected parent product is itself a converted variant. Variants cannot be nested.',
        'CONVERSION_ALREADY_CONVERTED' => 'This product has already been converted into a variant.',
        'CONVERSION_SOURCE_HAS_VARIANTS' => 'This product still has its own variants. Detach or convert them one by one before converting the product itself.',
        'CONVERSION_SOURCE_IS_STOCKED_ONLY' => 'The stock of this product could not be transferred to the variant. Nothing was changed.',
        'CONVERSION_BLOCKED_RESERVATIONS' => 'This product has active stock reservations. Release or fulfil them before converting.',
        'CONVERSION_BLOCKED_OPEN_ORDERS' => 'This product appears in orders that are still open. Convert it after those orders reach a terminal state.',
        'CONVERSION_BLOCKED_PARENT_CATEGORY' => 'The parent product belongs to a different category and no target category was confirmed.',
        'SELF_REFERENCE' => 'A product cannot be related to itself.',
        'DUPLICATE_RELATION' => 'That product relationship already exists.',
        'INVALID_TRANSITION' => 'That status change is not allowed from the current state.',
        'INCOMPLETE_PRODUCT' => 'The product is missing required data and cannot be published.',
        'MISSING_REQUIRED_ATTRIBUTE' => 'A required technical attribute for this category was not provided.',
        'UNKNOWN_ATTRIBUTE' => 'That attribute is not defined for the selected category.',
        'INVALID_ATTRIBUTE_VALUE' => 'The value for :code is not valid for its attribute type.',
        'UNKNOWN_ATTRIBUTE_OPTION' => 'The value for :code is not one of the accepted options.',
        'UNSAFE_URL' => 'That remote URL is not permitted for import.',
        'UNSUPPORTED_FORMAT' => 'Only CSV and JSON imports are supported.',
        'EMPTY_IMPORT' => 'The import file contained no usable rows.',
        'ATTRIBUTE_IN_USE' => 'This attribute (or its options) is still used by products and cannot be deleted. Detach it from the category first.',
        'IMPORT_VARIANT_REQUIRES_APPROVAL' => 'This row declares a parent variant and must be applied through the source approval step, not the generic importer.',
        'TABAM_CATEGORY_UNMAPPED' => 'Map this row to an existing category before approving it.',
        'TABAM_BRAND_UNMAPPED' => 'Map this row to an existing brand (or create one) before approving it.',
        'TABAM_PARENT_UNCONFIRMED' => 'Confirm the parent product for this variant before approving it.',
        'TABAM_PARENT_ACTIVE_STAGED' => 'The parent is an active product; the variant was staged so nothing is exposed until you approve attaching it.',
        'TABAM_COST_FORBIDDEN' => 'You are not permitted to write the purchase cost for this row.',
        'TABAM_PRICE_UNREPRESENTABLE' => 'The price or cost for this row cannot be represented exactly; fix the figures before approving.',
        'TABAM_HOST_NOT_ALLOWED' => 'Only public TAB.am HTTPS links are allowed for source ingestion.',
        'TABAM_STAGING_EMPTY' => 'The private TAB.am staging dataset is empty; load it locally first (lumex:tabam:stage).',
        'TABAM_SELECTION_EMPTY' => 'No rows are selected; mark at least one staged product first.',
        'TABAM_SELECTION_TOO_LARGE' => 'At most 40 staged products can be prepared per request.',
    ],

    'attribute' => [
        'integer' => 'The attribute :code must be a whole number.',
        'decimal' => 'The attribute :code must be a number.',
        'option' => 'The attribute :code does not accept the value ":value".',
    ],

    'variant_axes' => [
        'color' => 'Color',
        'colour' => 'Color',
        'finish' => 'Finish',
        'size' => 'Size',
    ],

    'import' => [
        'queued' => 'The import has been accepted and is processing in batches.',
        'preview' => 'Preview only — no records were written.',
        'row_error' => 'Row :row: :message',
    ],

    'export' => [
        'filename' => 'lumex-catalog',
    ],

];
