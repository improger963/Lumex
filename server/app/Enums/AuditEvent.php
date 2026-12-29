<?php

namespace App\Enums;

/**
 * Canonical audit events recorded by App\Listeners\RecordAuditEvent.
 *
 * The frontend never sends these tokens — Actions dispatch a domain event
 * which the listener converts into a row. The `domain` grouping is used by
 * `GET /api/v1/admin/audit-logs` filters.
 */
enum AuditEvent: string
{
    // Authentication
    case LoginSuccess = 'auth.login.success';
    case LoginFailed = 'auth.login.failed';
    case Logout = 'auth.logout';
    case LogoutAll = 'auth.logout.all';
    case SessionRevoked = 'auth.session.revoked';

    // Registration & profile
    case CustomerRegistered = 'identity.register.customer';
    case StaffCreated = 'identity.staff.created';
    case ProfileUpdated = 'identity.profile.updated';
    case PasswordChanged = 'identity.password.changed';

    // Recovery
    case PasswordResetRequested = 'recovery.password.requested';
    case PasswordResetCompleted = 'recovery.password.completed';
    case EmailVerificationRequested = 'recovery.email.requested';
    case EmailVerified = 'recovery.email.verified';

    // RBAC
    case RoleAssigned = 'rbac.role.assigned';
    case RoleRevoked = 'rbac.role.revoked';
    case RoleCreated = 'rbac.role.created';
    case RoleUpdated = 'rbac.role.updated';
    case PermissionChanged = 'rbac.permission.changed';

    // Account lifecycle
    case AccountSuspended = 'account.suspended';
    case AccountReactivated = 'account.reactivated';
    case AccountArchived = 'account.archived';

    // Catalog (Backend V3)
    case ProductCreated = 'catalog.product.created';
    case ProductUpdated = 'catalog.product.updated';
    case ProductPublished = 'catalog.product.published';
    case ProductArchived = 'catalog.product.archived';
    case CategoryCreated = 'catalog.category.created';
    case CategoryUpdated = 'catalog.category.updated';
    case CategoryDeleted = 'catalog.category.deleted';
    case CategoryRestored = 'catalog.category.restored';
    case CategoryActivated = 'catalog.category.activated';
    case CategoryDeactivated = 'catalog.category.deactivated';
    case CategoryPublished = 'catalog.category.published';
    case CategoryUnpublished = 'catalog.category.unpublished';
    case CategoryArchived = 'catalog.category.archived';
    case CategoryPurged = 'catalog.category.purged';
    case BrandCreated = 'catalog.brand.created';
    case BrandUpdated = 'catalog.brand.updated';
    case BrandRestored = 'catalog.brand.restored';
    case BrandActivated = 'catalog.brand.activated';
    case BrandDeactivated = 'catalog.brand.deactivated';
    case BrandPublished = 'catalog.brand.published';
    case BrandUnpublished = 'catalog.brand.unpublished';
    case BrandArchived = 'catalog.brand.archived';
    case BrandPurged = 'catalog.brand.purged';
    case AttributeUpdated = 'catalog.attribute.updated';
    case ProductImported = 'catalog.product.imported';
    case ProductExported = 'catalog.product.exported';

    // Physical price-label designer (Visual Price Label Designer §12). A reusable
    // template changes every future label, so create/update/delete trail; a print
    // batch is recorded once with the resolved count so "who printed what price"
    // stays answerable without a row per sticker.
    case PriceLabelTemplateCreated = 'catalog.price_label_template.created';
    case PriceLabelTemplateUpdated = 'catalog.price_label_template.updated';
    case PriceLabelTemplateDeleted = 'catalog.price_label_template.deleted';
    case PriceLabelTemplateDuplicated = 'catalog.price_label_template.duplicated';
    case PriceLabelsPrinted = 'catalog.price_labels.printed';

    // Inventory (Backend V4)
    case WarehouseCreated = 'inventory.warehouse.created';
    case WarehouseUpdated = 'inventory.warehouse.updated';
    case StockAdjusted = 'inventory.stock.adjusted';
    case StockReceived = 'inventory.stock.received';
    case StockIssued = 'inventory.stock.issued';
    case StockReversed = 'inventory.stock.reversed';
    case ReservationCreated = 'inventory.reservation.created';
    case ReservationReleased = 'inventory.reservation.released';
    case ReservationConsumed = 'inventory.reservation.consumed';
    case ReservationExpired = 'inventory.reservation.expired';
    case TransferCreated = 'inventory.transfer.created';
    case TransferApproved = 'inventory.transfer.approved';
    case TransferDispatched = 'inventory.transfer.dispatched';
    case TransferReceived = 'inventory.transfer.received';
    case TransferCancelled = 'inventory.transfer.cancelled';
    case CountCreated = 'inventory.count.created';
    case CountUpdated = 'inventory.count.updated';
    case CountSubmitted = 'inventory.count.submitted';
    case CountCompleted = 'inventory.count.completed';
    case CountCancelled = 'inventory.count.cancelled';
    case InventoryImported = 'inventory.import.completed';

    // Phase 02/03 — the procurement and supplier-audit cases were retired with
    // the warehouse console; their historical audit rows stay in the archive.

    // Pricing & promotions (Backend V5 §32)
    case PriceListCreated = 'pricing.price_list.created';
    case PriceListUpdated = 'pricing.price_list.updated';
    case PriceListPublished = 'pricing.price_list.published';
    case PriceListRetired = 'pricing.price_list.retired';
    case PricingAssignmentUpdated = 'pricing.assignment.updated';
    case PricingAssignmentRevoked = 'pricing.assignment.revoked';
    case VolumeTierUpdated = 'pricing.volume_tier.updated';
    case VolumeTierDeleted = 'pricing.volume_tier.deleted';
    case BasePriceUpdated = 'pricing.base_price.updated';
    case PromotionCreated = 'pricing.promotion.created';
    case PromotionUpdated = 'pricing.promotion.updated';
    case PromotionTransitioned = 'pricing.promotion.transitioned';
    case PromotionDeleted = 'pricing.promotion.deleted';
    case CouponCreated = 'pricing.coupon.created';
    case CouponUpdated = 'pricing.coupon.updated';
    case CouponDeleted = 'pricing.coupon.deleted';
    case CouponReserved = 'pricing.coupon.reserved';
    case CouponConsumed = 'pricing.coupon.consumed';
    case CouponReleased = 'pricing.coupon.released';
    case CouponExpired = 'pricing.coupon.expired';
    case TaxConfigurationUpdated = 'pricing.tax.updated';
    case QuoteRecorded = 'pricing.quote.recorded';
    case BulkPricePreviewed = 'pricing.bulk.previewed';
    case BulkPriceConfirmed = 'pricing.bulk.confirmed';
    case PriceImported = 'pricing.import.completed';
    case PriceExported = 'pricing.export.completed';

    // Orders / checkout (Backend V6 §37)
    case OrderPlaced = 'order.placed';
    case OrderConfirmed = 'order.confirmed';
    case OrderStatusChanged = 'order.status.changed';
    case OrderAmended = 'order.amended';
    case OrderCommerciallyAmended = 'order.commercial.amended';
    case OrderQuantityAmended = 'order.quantity.amended';
    case OrderAddressAmended = 'order.address.amended';
    case OrderWarehouseReassigned = 'order.warehouse.reassigned';
    case OrderFulfilled = 'order.fulfilled';
    case OrderCompleted = 'order.completed';
    case OrderCancelled = 'order.cancelled';
    case OrderDocumentGenerated = 'order.document.generated';
    case OrderNoteAdded = 'order.note.added';

    // Payments (Backend V7 §14) — every money movement is auditable.
    case PaymentIntentInitiated = 'payment.intent.initiated';
    case PaymentAuthorized = 'payment.authorized';
    case PaymentCaptured = 'payment.captured';
    case CashCollectionConfirmed = 'payment.cash.confirmed';
    case BankTransferConfirmed = 'payment.bank.confirmed';
    case PaymentFailed = 'payment.failed';
    case PaymentIntentCancelled = 'payment.intent.cancelled';
    case PaymentIntentExpired = 'payment.intent.expired';
    case PaymentEvidenceUploaded = 'payment.evidence.uploaded';
    case PaymentReconciled = 'payment.reconciled';
    case PaymentWebhookProcessed = 'payment.webhook.processed';
    case RefundRequested = 'refund.requested';
    case RefundApproved = 'refund.approved';
    case RefundExecuted = 'refund.executed';
    case RefundFailed = 'refund.failed';
    case RefundCancelled = 'refund.cancelled';

    // Customer returns (Backend V7 §35-§43)
    case ReturnRequested = 'return.requested';
    case ReturnAuthorized = 'return.authorized';
    case ReturnRejected = 'return.rejected';
    case ReturnReceived = 'return.received';
    case ReturnInspected = 'return.inspected';
    case ReturnDispositioned = 'return.dispositioned';
    case ReturnCompleted = 'return.completed';
    case ReturnCancelled = 'return.cancelled';

    // Delivery (Backend V7 §23)
    case DeliveryQuoteCreated = 'delivery.quote.created';

    // Phase 03 — the finance/accounting and supplier-accounting audit cases
    // were retired with the double-entry console. Historical audit rows that
    // carry those string keys stay untouched in the audit_logs archive.

    // CMS content (V9 §1) — every committed version is an audit-worthy write,
    // because a published document is customer-facing and reversible.
    case ContentDraftSaved = 'content.draft.saved';
    case ContentPublished = 'content.published';
    case ContentUnpublished = 'content.unpublished';
    case ContentScheduled = 'content.scheduled';
    case ContentReverted = 'content.reverted';
    case ContentPageCreated = 'content.page.created';
    case ContentPageDeleted = 'content.page.deleted';

    // Media library (V9 §2) — bytes leaving the disk are irreversible, so
    // upload, alt-text edit and deletion all trail separately.
    case MediaUploaded = 'media.uploaded';
    case MediaReplaced = 'media.replaced';
    case MediaAltUpdated = 'media.alt.updated';
    case MediaDeleted = 'media.deleted';

    // Support conversations (V9 §3) — staff reads a customer's thread, so
    // access itself is logged, not only writes.
    case ChatConversationOpened = 'chat.conversation.opened';
    case ChatMessageSent = 'chat.message.sent';
    case ChatConversationAssigned = 'chat.conversation.assigned';
    case ChatConversationStatusChanged = 'chat.conversation.status';
    case ChatConversationRead = 'chat.conversation.read';
    case ChatConversationUpdated = 'chat.conversation.updated';

    // Outbound communication (V9 §3) — a real mail send leaves the building, so
    // its outcome must be attributable; retries included. Queuing is not audited:
    // the outbox row is itself the record that a message was created and what
    // happened to it. Editing a template changes what every future customer
    // receives, and a manual resend is a deliberate human action, so both trail
    // separately too.
    case NotificationSent = 'notification.sent';
    case NotificationFailed = 'notification.failed';
    case NotificationPreferenceUpdated = 'notification.preference.updated';
    case NotificationTemplateUpdated = 'notification.template.updated';
    case OutboxMessageResent = 'outbox.message.resent';

    // Telegram Business Notification Center — binding lifecycle and integration
    // settings. Delivery outcomes themselves are audited as NotificationSent /
    // NotificationFailed on the shared outbox, so no separate case exists.
    case TelegramBindingCodeIssued = 'telegram.binding.code_issued';
    case TelegramBindingLinked = 'telegram.binding.linked';
    case TelegramBindingRevoked = 'telegram.binding.revoked';
    case TelegramBindingPreferencesUpdated = 'telegram.binding.preferences.updated';
    case TelegramTemplateUpdated = 'telegram.template.updated';
    case TelegramSettingsUpdated = 'telegram.settings.updated';

    // Telegram Dynamic Admin Configuration — credential and webhook lifecycle.
    // Metadata NEVER carries a secret value: bot identity, source and posture
    // only, so the audit ledger stays readable and leak-free.
    case TelegramCredentialsSaved = 'telegram.credentials.saved';
    case TelegramCredentialsDisconnected = 'telegram.credentials.disconnected';
    case TelegramWebhookReconnected = 'telegram.webhook.reconnected';

    // Store settings & engagement (real-backend parity tranche). These were the
    // last writes that only ever existed inside the browser's IndexedDB, so each
    // one now trails server-side like everything else.
    case StoreSettingsUpdated = 'settings.store.updated';
    case ReviewSubmitted = 'engagement.review.submitted';
    case ReviewModerated = 'engagement.review.moderated';
    case CallbackRequested = 'engagement.callback.requested';
    case CallbackHandled = 'engagement.callback.handled';
    case NewsletterSubscribed = 'engagement.newsletter.subscribed';
    case BackInStockSubscribed = 'engagement.back_in_stock.subscribed';
    case BackInStockNotified = 'engagement.back_in_stock.notified';
    case AccountDeleted = 'identity.account.deleted';
}
