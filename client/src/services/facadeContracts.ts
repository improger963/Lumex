// Facade parameter contracts for the `api` surface.
//
// These tuples are the exact parameter shapes the admin/storefront call sites
// pass to the facade. They were extracted from the pre-HTTP mock signatures so
// the facade keeps its historical contract after the mock layer was removed —
// every method now delegates to its HTTP transport, which accepts the same
// shapes.

import type { AddressPayload, AdminChatsParams, AdminDiscountsParams, AdminStatsPeriod, AdminUsersParams, BrandPayload, CatalogLifecycleAction, CategoryPayload, ContentPayload, CouponPayload, CreateOrderPayload, CreateReviewPayload, DayRange, FinanceSettings, FinanceSimulatorInput, GetProductsParams, Locale, NotificationTemplateKey, OperationInput, OrderStatus, OutboxQueryParams, PaymentStatus, Product, ProductAvailabilityType, ProductDiscount, ProductOperationRequest, ProductPayload, ProductReviewStatus, ProductVariantPayload, PromoRulePayload, StockMovementReason, StoreSettings, UpdateNotificationPreferencesPayload, UpdateProfilePayload, UserRole } from './types';

export type AdminAdjustOrderPromiseArgs = [
  id: string,
  payload: { minDate: string; maxDate: string; reason: string },
  options?: { expectedVersion?: number },
];

export type AdminAdjustStockArgs = [
  params: {
  productId: string;
  delta: number;
  reason: Extract<StockMovementReason, 'restock' | 'deduction' | 'damage' | 'correction'>;
  note?: string;
  variantId?: string;
  operationId?: string;
  expectedVersion?: number;
},
];

export type AdminBulkDeleteDiscountArgs = [
  ids: string[],
];

export type AdminBulkDeleteProductsArgs = [
  ids: string[],
];

export type AdminBulkToggleDiscountArgs = [
  ids: string[],
  active: boolean,
];

export type AdminBulkToggleProductsArgs = [
  ids: string[],
  active: boolean,
];

export type AdminBulkUpdateMarkupArgs = [
  ids: string[],
  markupPercent: number,
];

export type AdminBulkUpdateOrderStatusArgs = [
  ids: string[],
  status: OrderStatus,
  options?: { reason?: string },
];

export type AdminBulkUpdateProductsArgs = [
  ids: string[],
  patch: {
    categoryId?: string;
    brandId?: string;
    active?: boolean;
    discount?: ProductDiscount | null;
    stock?: number;
    price?: number;
    availabilityType?: ProductAvailabilityType;
    leadTimeDays?: DayRange | null;
    handlingDays?: number | null;
    pickupReady?: boolean;
  },
];

export type AdminCancelOrderArgs = [
  id: string,
  options: { reason: string; expectedVersion?: number },
];

export type AdminCreateBrandArgs = [
  payload: BrandPayload,
];

export type AdminCreateCategoryArgs = [
  payload: CategoryPayload,
];

export type AdminCreateCouponArgs = [
  payload: CouponPayload,
];

export type AdminCreateProductArgs = [
  payload: ProductPayload,
];

export type AdminGetVariantsArgs = [
  productId: string,
];

export type AdminCreateVariantArgs = [
  productId: string,
  payload: ProductVariantPayload,
  basePrice: number,
];

export type AdminUpdateVariantArgs = [
  productId: string,
  variantId: string,
  payload: ProductVariantPayload,
  basePrice: number,
];

export type AdminDeleteVariantArgs = [
  productId: string,
  variantId: string,
];

export type AdminSaveVariantImagesArgs = [
  productId: string,
  variantId: string,
  images: string[],
];

export type AdminCreatePromoRuleArgs = [
  payload: PromoRulePayload,
];

export type AdminDeleteBrandArgs = [
  id: string,
];

export type AdminListBrandsArgs = [
  archived?: boolean,
];

export type AdminRestoreBrandArgs = [
  id: string,
];

export type AdminBrandLifecycleArgs = [
  id: string,
  action: CatalogLifecycleAction,
  expectedVersion?: number,
];

export type AdminPurgeBrandArgs = [
  id: string,
];

export type AdminCategoryLifecycleArgs = [
  id: string,
  action: CatalogLifecycleAction,
  expectedVersion?: number,
];

export type AdminPurgeCategoryArgs = [
  id: string,
];

export type AdminRestoreCategoryArgs = [
  id: string,
];

export type AdminDeleteCategoryArgs = [
  id: string,
];

export type AdminDeleteCouponArgs = [
  id: string,
];

export type AdminDeleteProductArgs = [
  id: string,
];

export type AdminDeletePromoRuleArgs = [
  id: string,
];

export type AdminDeleteUserArgs = [
  id: string,
];

export type AdminDuplicateProductArgs = [
  id: string,
];

export type AdminExportOutboxArgs = [
  params?: OutboxQueryParams,
];

export type AdminGetAuditLogsArgs = [
  params?: {
  entityType?: string;
  search?: string;
  page?: number;
  pageSize?: number;
},
];

export type AdminGetChatConversationsArgs = [
  params?: AdminChatsParams,
];

export type AdminGetChatMessagesArgs = [
  conversationId: string,
];

export type AdminGetDiscountsArgs = [
  params?: AdminDiscountsParams,
];

export type AdminGetFinanceArgs = [
  period?: AdminStatsPeriod,
];

export type AdminGetNotificationTemplatesArgs = [

];

export type AdminGetOutboxArgs = [
  params?: OutboxQueryParams,
];

export type AdminGetProductsArgs = [
  params?: GetProductsParams,
];

export type AdminGetStaffUsersArgs = [

];

export type AdminGetStatsArgs = [
  period?: AdminStatsPeriod,
];

export type AdminGetUsersArgs = [
  params?: AdminUsersParams,
];

export type AdminGlobalSearchArgs = [
  query: string,
];

export type AdminHandleCallbackArgs = [
  id: string,
];

export type AdminImportProductsCsvArgs = [
  rows: ProductPayload[],
];

export type AdminMarkBackInStockNotifiedArgs = [
  id: string,
];

export type AdminModerateReviewArgs = [
  id: string,
  status: ProductReviewStatus,
];

export type AdminReorderCategoriesArgs = [
  parentId: string | null,
  orderedIds: string[],
];

export type AdminReplyChatMessageArgs = [
  conversationId: string,
  text: string,
];

export type AdminResendOutboxMessageArgs = [
  id: string,
];

export type AdminRunProductOperationArgs = [
  request: ProductOperationRequest,
  preview?: boolean,
];

export type AdminRestoreProductsArgs = [
  products: Product[],
];

export type AdminSimulatePriceChangeArgs = [
  input: FinanceSimulatorInput,
  period?: AdminStatsPeriod,
];

export type AdminToggleProductArgs = [
  id: string,
];

export type AdminToggleUserBlockArgs = [
  id: string,
  blocked: boolean,
];

export type AdminUpdateBrandArgs = [
  id: string,
  payload: Partial<BrandPayload>,
];

export type AdminUpdateCategoryArgs = [
  id: string,
  payload: Partial<CategoryPayload>,
];

export type AdminUpdateCouponArgs = [
  id: string,
  payload: Partial<CouponPayload>,
];

export type AdminUpdateFinanceSettingsArgs = [
  payload: Partial<FinanceSettings>,
];

export type AdminUpdateLowStockThresholdArgs = [
  productId: string,
  threshold: number,
  operation?: OperationInput,
];

export type AdminUpdateNotificationTemplateArgs = [
  key: NotificationTemplateKey,
  payload: {
    emailSubject: { hy: string; ru: string };
    emailBody: { hy: string; ru: string };
    smsBody: { hy: string; ru: string };
    expectedVersion?: number;
  },
];

export type AdminUpdateOrderNoteArgs = [
  id: string,
  note: string,
  options?: { expectedVersion?: number },
];

export type AdminUpdateOrderPaymentStatusArgs = [
  id: string,
  paymentStatus: PaymentStatus,
  options?: { expectedVersion?: number },
];

export type AdminUpdateOrderStatusArgs = [
  id: string,
  status: OrderStatus,
  note?: string,
  options?: { expectedVersion?: number; reason?: string },
];

export type AdminUpdateProductArgs = [
  id: string,
  payload: Partial<ProductPayload>,
];

export type AdminUpdatePromoRuleArgs = [
  id: string,
  payload: Partial<PromoRulePayload>,
];

export type AdminUpdateSettingsArgs = [
  // `updatedAt` is server-owned document metadata and is never sent on save;
  // `version` (when present) is converted into the optimistic-concurrency
  // `expectedVersion` the server enforces.
  payload: Omit<StoreSettings, 'updatedAt'> & { expectedVersion?: number },
];

export type AdminUpdateUserNoteArgs = [
  id: string,
  adminNote: string,
];

export type AdminUpdateUserRoleArgs = [
  id: string,
  role: UserRole,
];

export type AdminValidateProductsCsvArgs = [
  rawRows: Record<string, string>[],
];

export type CancelMyOrderArgs = [
  id: string,
];

export type CreateAddressArgs = [
  payload: AddressPayload,
];

export type CreateCallbackRequestArgs = [
  payload: {
  name: string;
  phone: string;
  topic?: string;
  message?: string;
},
];

export type CreateOrderArgs = [
  payload: CreateOrderPayload,
];

export type CreateProductReviewArgs = [
  payload: CreateReviewPayload,
];

export type DeleteAddressArgs = [
  id: string,
];

export type DeleteMyAccountArgs = [
  password: string,
];

export type GetInAppNotificationsArgs = [
  // Audit F08: the bell carries no identity params — the server resolves the
  // caller from the session and its own guest-access cookie.
];

export type GetProductArgs = [
  slug: string,
  options?: { allowInactivePreview?: boolean },
];

export type GetProductReviewsArgs = [
  productId: string,
];

export type GetProductsArgs = [
  params?: GetProductsParams,
];

export type GetVisitorChatConversationArgs = [
  visitorId: string,
];

export type MarkAllInAppNotificationsReadArgs = [
  // Audit F08: no identity params (see GetInAppNotificationsArgs).
];

export type MarkInAppNotificationReadArgs = [
  id: string,
];

export type MarkVisitorChatReadArgs = [
  visitorId: string,
];

export type PublishContentRecordArgs = [
  key: string,
  expectedVersion?: number,
];

export type RequestPasswordResetArgs = [
  email: string,
];

export type RevertContentToVersionArgs = [
  key: string,
  version: number,
];

export type SaveContentDraftArgs = [
  key: string,
  payload: ContentPayload,
];

export type ScheduleContentRecordArgs = [
  key: string,
  publishAt: string,
  unpublishAt?: string,
  expectedVersion?: number,
];

export type SendVisitorChatMessageArgs = [
  payload: {
  visitorId: string;
  name?: string;
  contact?: string;
  text: string;
  locale?: Locale;
},
];

export type SetDefaultAddressArgs = [
  id: string,
];

export type StartOrUpdateVisitorChatArgs = [
  payload: {
  visitorId: string;
  name: string;
  contact: string;
  locale?: Locale;
},
];

export type SubscribeBackInStockArgs = [
  payload: {
  productId: string;
  email: string;
  phone?: string;
},
];

export type SubscribeNewsletterArgs = [
  email: string,
  locale: Locale,
];

export type UnpublishContentRecordArgs = [
  key: string,
  expectedVersion?: number,
];

export type UpdateAddressArgs = [
  id: string,
  payload: Partial<AddressPayload>,
];

export type UpdateMyNotificationPreferencesArgs = [
  payload: UpdateNotificationPreferencesPayload,
];

export type UpdateProfileArgs = [
  payload: UpdateProfilePayload,
];

export type ValidateCartLinesArgs = [
  lines: {
    productId: string;
    variantId?: string;
    qty: number;
    expectedPrice?: number;
  }[],
];

