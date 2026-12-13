import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { DB_VERSION, getDb, resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { getPublicSiteContent } from '../mockApiContent';
import { ensureSeeded } from '../seed';

/**
 * Backup/restore must carry the CMS layer (DB v8) and must not wipe stores a
 * legacy backup file simply does not know about.
 */
describe('database backup includes CMS content', () => {
  beforeEach(async () => {
    useAuthStore.getState().logout();
    await resetDbInstance();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('lumex_db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
      window.sessionStorage.clear();
    }
  });

  async function loginAsAdmin() {
    await ensureSeeded();
    // Reading the public site content triggers the lazy CMS seed.
    await getPublicSiteContent();
    const res = await mockApi.login('admin@lumex.am', 'admin123');
    useAuthStore.getState().setAuth(res.user, res.token);
  }

  it('exports content and media stores at the current schema version', async () => {
    await loginAsAdmin();
    const backup = await mockApi.adminExportDatabase();

    expect(backup.version).toBe(DB_VERSION);
    expect(Array.isArray(backup.stores.content)).toBe(true);
    expect((backup.stores.content as unknown[]).length).toBeGreaterThan(0);
    expect(Array.isArray(backup.stores.media)).toBe(true);
  });

  it('restores the backup and keeps content rows intact', async () => {
    await loginAsAdmin();
    const backup = await mockApi.adminExportDatabase();
    const contentCount = (backup.stores.content as unknown[]).length;

    const result = await mockApi.adminImportDatabase(backup);

    expect(result.ok).toBe(true);
    expect(result.restoredCounts.content).toBe(contentCount);
    const db = await getDb();
    expect(await db.count('content')).toBe(contentCount);
  });

  it('does not wipe content when a legacy backup omits the store', async () => {
    await loginAsAdmin();
    const backup = await mockApi.adminExportDatabase();
    const contentCount = (backup.stores.content as unknown[]).length;
    expect(contentCount).toBeGreaterThan(0);

    const legacy = {
      ...backup,
      version: 7,
      stores: { ...backup.stores },
    } as typeof backup;
    delete (legacy.stores as Record<string, unknown>).content;
    delete (legacy.stores as Record<string, unknown>).media;

    const result = await mockApi.adminImportDatabase(legacy);

    expect(result.ok).toBe(true);
    // Reported count reflects what is still stored, not zero.
    expect(result.restoredCounts.content).toBe(contentCount);
    const db = await getDb();
    expect(await db.count('content')).toBe(contentCount);
  });
});
