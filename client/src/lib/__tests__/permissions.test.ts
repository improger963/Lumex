import { describe, expect, it } from 'vitest';
import {
  ALL_CAPABILITIES,
  PERMISSION_MATRIX,
  ROUTE_CAPABILITY_MAP,
  can,
  canAll,
  canAny,
  canViewCostPrice,
  canViewMargin,
  isStaff,
  type Capability,
} from '../permissions';

const ADMIN_ONLY: readonly Capability[] = [
  'products.costPrice',
  'products.margin',
  'content.siteInfo',
  'content.navigation',
  'content.pages',
  'content.legal',
  'content.seo',
  'content.homeBuilder',
  'users',
  'settings',
  'audit',
  'backup',
];

const MANAGER_ALLOWED: readonly Capability[] = [
  'orders',
  'inventory',
  'products',
  'content.banners',
  'content.announcement',
  'content.faq',
  'content.media',
];

describe('permissions · admin', () => {
  it('holds every capability', () => {
    for (const cap of ALL_CAPABILITIES) {
      expect(can('admin', cap)).toBe(true);
    }
  });

  it('has no duplicate capabilities in the master list', () => {
    expect(new Set(ALL_CAPABILITIES).size).toBe(ALL_CAPABILITIES.length);
  });

  it('sees cost price and margin', () => {
    expect(canViewCostPrice('admin')).toBe(true);
    expect(canViewMargin('admin')).toBe(true);
  });
});

describe('permissions · manager', () => {
  it('holds operations + merchandising content capabilities', () => {
    for (const cap of MANAGER_ALLOWED) {
      expect(can('manager', cap)).toBe(true);
    }
  });

  it('is denied every admin-only capability', () => {
    for (const cap of ADMIN_ONLY) {
      expect(can('manager', cap)).toBe(false);
    }
  });

  it('cannot see cost price or margin by default', () => {
    expect(canViewCostPrice('manager')).toBe(false);
    expect(canViewMargin('manager')).toBe(false);
  });
});

describe('permissions · customer', () => {
  it('holds no capabilities at all', () => {
    for (const cap of ALL_CAPABILITIES) {
      expect(can('customer', cap)).toBe(false);
    }
    expect(PERMISSION_MATRIX.customer.size).toBe(0);
  });

  it('is not staff', () => {
    expect(isStaff('customer')).toBe(false);
    expect(isStaff('admin')).toBe(true);
    expect(isStaff('manager')).toBe(true);
  });
});

describe('permissions · unknown / missing role', () => {
  it('denies null, undefined and unknown roles', () => {
    expect(can(null, 'orders')).toBe(false);
    expect(can(undefined, 'orders')).toBe(false);
    expect(can('ghost' as never, 'orders')).toBe(false);
    expect(isStaff(null)).toBe(false);
  });
});

describe('permissions · combinators', () => {
  it('canAll requires every capability', () => {
    expect(canAll('manager', ['orders', 'inventory'])).toBe(true);
    expect(canAll('manager', ['orders', 'users'])).toBe(false);
    expect(canAll('manager', [])).toBe(true);
  });

  it('canAny requires at least one capability', () => {
    expect(canAny('manager', ['users', 'orders'])).toBe(true);
    expect(canAny('manager', ['users', 'settings'])).toBe(false);
    expect(canAny('manager', [])).toBe(false);
  });
});

describe('permissions · route map', () => {
  it('gates admin-only routes to admin-only capabilities', () => {
    expect(ROUTE_CAPABILITY_MAP['settings']).toBe('settings');
    // Phase 05 §1 — the Website Management workspace gates per tab, not per route.
    expect(ROUTE_CAPABILITY_MAP['website']).toBeNull();
    expect(ROUTE_CAPABILITY_MAP['content']).toBeUndefined();
    // Phase 05 §8 — the users console and the audit log retired as routes: they
    // are tabs of the settings workspace, gated on their own capabilities there.
    expect(ROUTE_CAPABILITY_MAP['users']).toBeUndefined();
    expect(ROUTE_CAPABILITY_MAP['audit']).toBeUndefined();
  });

  it('every mapped capability is a real capability', () => {
    for (const cap of Object.values(ROUTE_CAPABILITY_MAP)) {
      if (cap === null) continue;
      expect(ALL_CAPABILITIES).toContain(cap);
    }
  });
});
