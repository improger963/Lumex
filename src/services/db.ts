import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Address,
  Brand,
  Category,
  Coupon,
  Order,
  Product,
  Session,
  StoreSettings,
  StoredUser,
} from './types';

export type MetaEntry = {
  key: string;
  value: boolean | string | number;
};

export type StoredSettingsEntry = StoreSettings & {
  id: string;
};

export interface LumexDB extends DBSchema {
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
}

const DB_NAME = 'lumex_db';
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<LumexDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<LumexDB>> {
  if (!dbPromise) {
    dbPromise = openDB<LumexDB>(DB_NAME, DB_VERSION, {
      upgrade(db, _oldVersion, _newVersion, transaction) {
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
