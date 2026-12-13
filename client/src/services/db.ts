import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Address,
  AuditLogEntry,
  BackInStockSubscription,
  Brand,
  CallbackRequest,
  Category,
  ChatConversation,
  ChatMessage,
  ContentRecord,
  Coupon,
  InAppNotification,
  MediaAsset,
  NewsletterSubscription,
  NotificationPreferences,
  NotificationTemplate,
  Order,
  OutboxMessage,
  Product,
  ProductReview,
  PromoRule,
  Session,
  Supplier,
  Purchase,
  PurchaseReceipt,
  ReturnRecord,
  CustomerRecord,
  FinancialAdjustment,
  StockMovement,
  StoreSettings,
  StoredUser,
  WishlistEntry,
} from './types';

export type MetaEntry = {
  key: string;
  value: boolean | string | number;
};

export type StoredSettingsEntry = StoreSettings & {
  id: string;
};

export interface LumexDB extends DBSchema {
  suppliers: { key: string; value: Supplier };
  purchases: {
    key: string; value: Purchase;
    indexes: { 'by-supplier': string; 'by-status': string; 'by-created': string };
  };
  purchaseReceipts: {
    key: string; value: PurchaseReceipt;
    indexes: { 'by-purchase': string; 'by-created': string };
  };
  returns: {
    key: string; value: ReturnRecord;
    indexes: { 'by-order': string; 'by-status': string; 'by-created': string };
  };
  customers: {
    key: string; value: CustomerRecord;
    indexes: { 'by-user': string; 'by-phone': string };
  };
  financialAdjustments: {
    key: string; value: FinancialAdjustment;
    indexes: { 'by-order': string; 'by-return': string; 'by-created': string };
  };
  products: {
    key: string;
    value: Product;
    indexes: {
      'by-slug': string;
      'by-category': string;
      'by-brand': string;
      'by-internal-code': number;
    };
  };
  categories: {
    key: string;
    value: Category;
    indexes: {
      'by-slug': string;
    };
  };
  brands: {
    key: string;
    value: Brand;
    indexes: {
      'by-slug': string;
    };
  };
  orders: {
    key: string;
    value: Order;
    indexes: {
      'by-status': string;
      'by-created': string;
      'by-user': string;
      'by-idempotency': string;
    };
  };
  users: {
    key: string;
    value: StoredUser;
    indexes: {
      'by-email': string;
    };
  };
  sessions: {
    key: string;
    value: Session;
    indexes: {
      'by-user': string;
    };
  };
  addresses: {
    key: string;
    value: Address;
    indexes: {
      'by-user': string;
    };
  };
  coupons: {
    key: string;
    value: Coupon;
    indexes: {
      'by-code': string;
    };
  };
  settings: {
    key: string;
    value: StoredSettingsEntry;
  };
  meta: {
    key: string;
    value: MetaEntry;
  };
  wishlist: {
    key: string;
    value: WishlistEntry;
    indexes: {
      'by-owner': string;
      'by-user': string;
    };
  };
  reviews: {
    key: string;
    value: ProductReview;
    indexes: {
      'by-product': string;
      'by-user': string;
      'by-status': string;
    };
  };
  stockMovements: {
    key: string;
    value: StockMovement;
    indexes: {
      'by-product': string;
      'by-created': string;
    };
  };
  backInStock: {
    key: string;
    value: BackInStockSubscription;
    indexes: {
      'by-product': string;
      'by-email': string;
    };
  };
  callbacks: {
    key: string;
    value: CallbackRequest;
    indexes: {
      'by-status': string;
      'by-created': string;
    };
  };
  newsletter: {
    key: string;
    value: NewsletterSubscription;
  };
  auditLogs: {
    key: string;
    value: AuditLogEntry;
    indexes: {
      'by-created': string;
      'by-entity': string;
    };
  };
  promoRules: {
    key: string;
    value: PromoRule;
    indexes: {
      'by-target': string;
    };
  };
  outbox: {
    key: string;
    value: OutboxMessage;
    indexes: {
      'by-created': string;
      'by-channel': string;
      'by-status': string;
      'by-template': string;
      'by-user': string;
      'by-recipient': string;
    };
  };
  notificationTemplates: {
    key: string;
    value: NotificationTemplate;
  };
  notificationPreferences: {
    key: string;
    value: NotificationPreferences;
    indexes: {
      'by-user': string;
      'by-email': string;
      'by-phone': string;
    };
  };
  inAppNotifications: {
    key: string;
    value: InAppNotification;
    indexes: {
      'by-created': string;
      'by-user': string;
      'by-email': string;
      'by-visitor': string;
    };
  };
  chatConversations: {
    key: string;
    value: ChatConversation;
    indexes: {
      'by-visitor': string;
      'by-status': string;
      'by-updated': string;
    };
  };
  chatMessages: {
    key: string;
    value: ChatMessage;
    indexes: {
      'by-conversation': string;
      'by-created': string;
    };
  };
  content: {
    key: string;
    value: ContentRecord;
    indexes: {
      'by-key': string;
      'by-kind': string;
      'by-status': string;
    };
  };
  media: {
    key: string;
    value: MediaAsset;
    indexes: {
      'by-created': string;
    };
  };
}

export const DB_NAME = 'lumex_db';
export const DB_VERSION = 9;

let dbPromise: Promise<IDBPDatabase<LumexDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<LumexDB>> {
  if (!dbPromise) {
    dbPromise = openDB<LumexDB>(DB_NAME, DB_VERSION, {
      blocked() {
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('lumex:database-blocked'));
      },
      blocking() {
        void dbPromise?.then((connection) => connection.close());
        dbPromise = null;
      },
      upgrade(db, _oldVersion, _newVersion, transaction) {
        if (!db.objectStoreNames.contains('suppliers')) db.createObjectStore('suppliers', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('purchases')) {
          const store = db.createObjectStore('purchases', { keyPath: 'id' });
          store.createIndex('by-supplier', 'supplierId');
          store.createIndex('by-status', 'status');
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('purchaseReceipts')) {
          const store = db.createObjectStore('purchaseReceipts', { keyPath: 'id' });
          store.createIndex('by-purchase', 'purchaseId');
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('returns')) {
          const store = db.createObjectStore('returns', { keyPath: 'id' });
          store.createIndex('by-order', 'orderId');
          store.createIndex('by-status', 'status');
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('customers')) {
          const store = db.createObjectStore('customers', { keyPath: 'id' });
          store.createIndex('by-user', 'userId', { unique: true });
          store.createIndex('by-phone', 'phone');
        }
        if (!db.objectStoreNames.contains('financialAdjustments')) {
          const store = db.createObjectStore('financialAdjustments', { keyPath: 'id' });
          store.createIndex('by-order', 'orderId');
          store.createIndex('by-return', 'returnId');
          store.createIndex('by-created', 'createdAt');
        }
        if (!db.objectStoreNames.contains('products')) {
          const productStore = db.createObjectStore('products', {
            keyPath: 'id',
          });
          productStore.createIndex('by-slug', 'slug', { unique: true });
          productStore.createIndex('by-category', 'categoryId');
          productStore.createIndex('by-brand', 'brandId');
          productStore.createIndex('by-internal-code', 'internalCode', {
            unique: false,
          });
        } else {
          const productStore = transaction.objectStore('products');
          if (!productStore.indexNames.contains('by-internal-code')) {
            productStore.createIndex('by-internal-code', 'internalCode', {
              unique: false,
            });
          }
        }

        if (!db.objectStoreNames.contains('categories')) {
          const categoryStore = db.createObjectStore('categories', {
            keyPath: 'id',
          });
          categoryStore.createIndex('by-slug', 'slug', { unique: true });
        }

        if (!db.objectStoreNames.contains('brands')) {
          const brandStore = db.createObjectStore('brands', {
            keyPath: 'id',
          });
          brandStore.createIndex('by-slug', 'slug', { unique: true });
        }

        if (!db.objectStoreNames.contains('orders')) {
          const orderStore = db.createObjectStore('orders', {
            keyPath: 'id',
          });
          orderStore.createIndex('by-status', 'status');
          orderStore.createIndex('by-created', 'createdAt');
          orderStore.createIndex('by-user', 'userId');
          orderStore.createIndex('by-idempotency', 'idempotencyKey');
        } else {
          const orderStore = transaction.objectStore('orders');
          if (!orderStore.indexNames.contains('by-user')) {
            orderStore.createIndex('by-user', 'userId');
          }
          if (!orderStore.indexNames.contains('by-idempotency')) {
            orderStore.createIndex('by-idempotency', 'idempotencyKey');
          }
        }

        if (!db.objectStoreNames.contains('users')) {
          const userStore = db.createObjectStore('users', {
            keyPath: 'id',
          });
          userStore.createIndex('by-email', 'email', { unique: true });
        }

        if (!db.objectStoreNames.contains('sessions')) {
          const sessionStore = db.createObjectStore('sessions', {
            keyPath: 'token',
          });
          sessionStore.createIndex('by-user', 'userId');
        }

        if (!db.objectStoreNames.contains('addresses')) {
          const addressStore = db.createObjectStore('addresses', {
            keyPath: 'id',
          });
          addressStore.createIndex('by-user', 'userId');
        }

        if (!db.objectStoreNames.contains('coupons')) {
          const couponStore = db.createObjectStore('coupons', {
            keyPath: 'id',
          });
          couponStore.createIndex('by-code', 'code', { unique: true });
        }

        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains('wishlist')) {
          const wishlistStore = db.createObjectStore('wishlist', {
            keyPath: 'id',
          });
          wishlistStore.createIndex('by-owner', 'ownerKey');
          wishlistStore.createIndex('by-user', 'userId');
        }

        if (!db.objectStoreNames.contains('reviews')) {
          const reviewsStore = db.createObjectStore('reviews', {
            keyPath: 'id',
          });
          reviewsStore.createIndex('by-product', 'productId');
          reviewsStore.createIndex('by-user', 'userId');
          reviewsStore.createIndex('by-status', 'status');
        }

        if (!db.objectStoreNames.contains('stockMovements')) {
          const movementsStore = db.createObjectStore('stockMovements', {
            keyPath: 'id',
          });
          movementsStore.createIndex('by-product', 'productId');
          movementsStore.createIndex('by-created', 'createdAt');
        }

        if (!db.objectStoreNames.contains('backInStock')) {
          const backStore = db.createObjectStore('backInStock', {
            keyPath: 'id',
          });
          backStore.createIndex('by-product', 'productId');
          backStore.createIndex('by-email', 'email');
        }

        if (!db.objectStoreNames.contains('callbacks')) {
          const cbStore = db.createObjectStore('callbacks', {
            keyPath: 'id',
          });
          cbStore.createIndex('by-status', 'status');
          cbStore.createIndex('by-created', 'createdAt');
        }

        if (!db.objectStoreNames.contains('newsletter')) {
          db.createObjectStore('newsletter', { keyPath: 'email' });
        }

        if (!db.objectStoreNames.contains('auditLogs')) {
          const auditStore = db.createObjectStore('auditLogs', {
            keyPath: 'id',
          });
          auditStore.createIndex('by-created', 'createdAt');
          auditStore.createIndex('by-entity', 'entityType');
        }

        if (!db.objectStoreNames.contains('promoRules')) {
          const promoStore = db.createObjectStore('promoRules', {
            keyPath: 'id',
          });
          promoStore.createIndex('by-target', 'targetId');
        }

        if (!db.objectStoreNames.contains('outbox')) {
          const outboxStore = db.createObjectStore('outbox', {
            keyPath: 'id',
          });
          outboxStore.createIndex('by-created', 'createdAt');
          outboxStore.createIndex('by-channel', 'channel');
          outboxStore.createIndex('by-status', 'status');
          outboxStore.createIndex('by-template', 'templateKey');
          outboxStore.createIndex('by-user', 'userId');
          outboxStore.createIndex('by-recipient', 'recipient');
        }

        if (!db.objectStoreNames.contains('notificationTemplates')) {
          db.createObjectStore('notificationTemplates', { keyPath: 'key' });
        }

        if (!db.objectStoreNames.contains('notificationPreferences')) {
          const prefStore = db.createObjectStore('notificationPreferences', {
            keyPath: 'id',
          });
          prefStore.createIndex('by-user', 'userId');
          prefStore.createIndex('by-email', 'email');
          prefStore.createIndex('by-phone', 'phone');
        }

        if (!db.objectStoreNames.contains('inAppNotifications')) {
          const inAppStore = db.createObjectStore('inAppNotifications', {
            keyPath: 'id',
          });
          inAppStore.createIndex('by-created', 'createdAt');
          inAppStore.createIndex('by-user', 'userId');
          inAppStore.createIndex('by-email', 'recipientEmail');
          inAppStore.createIndex('by-visitor', 'visitorId');
        }

        if (!db.objectStoreNames.contains('chatConversations')) {
          const chatConvStore = db.createObjectStore('chatConversations', {
            keyPath: 'id',
          });
          chatConvStore.createIndex('by-visitor', 'visitorId');
          chatConvStore.createIndex('by-status', 'status');
          chatConvStore.createIndex('by-updated', 'updatedAt');
        }

        if (!db.objectStoreNames.contains('chatMessages')) {
          const chatMsgStore = db.createObjectStore('chatMessages', {
            keyPath: 'id',
          });
          chatMsgStore.createIndex('by-conversation', 'conversationId');
          chatMsgStore.createIndex('by-created', 'createdAt');
        }

        if (!db.objectStoreNames.contains('content')) {
          const contentStore = db.createObjectStore('content', {
            keyPath: 'id',
          });
          contentStore.createIndex('by-key', 'key', { unique: true });
          contentStore.createIndex('by-kind', 'kind');
          contentStore.createIndex('by-status', 'status');
        }

        if (!db.objectStoreNames.contains('media')) {
          const mediaStore = db.createObjectStore('media', { keyPath: 'id' });
          mediaStore.createIndex('by-created', 'createdAt');
        }
      },
    });
  }
  return dbPromise;
}

export async function resetDbInstance(): Promise<void> {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // ignore close errors during teardown
    }
    dbPromise = null;
  }
}
