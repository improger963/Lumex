# LUMEX Admin Perfection Pass — Architecture & Verification Notes

## Overview
The **Admin Perfection Pass** delivers a fully robust, lightning-fast, production-grade administration suite for LUMEX that synchronizes instantly across storefronts, open browser tabs, customer accounts, carts, outboxes, and search indexes—without requiring a backend server (powered by a hardened IndexedDB mock API layer with atomic versioning, optimistic concurrency, and audit logging).

---

## Key Architectural Highlights

### 1. Central Query-Key Factory & Domain Invalidation (`src/lib/queryKeys.ts`)
- **Single Source of Truth**: All TanStack Query hooks use centralized query keys from `queryKeys.ts`.
- **Domain Invalidation Map**: Implemented domain-level invalidation functions (`invalidateDomain('products')`, `invalidateDomain('orders')`, `invalidateDomain('settings')`, etc.) that automatically invalidate every dependent query key across the app.
- **Cross-Tab Synchronization**: Uses `BroadcastChannel` (with `localStorage` fallback) to broadcast domain mutations across open tabs (admin and storefront). When an admin updates a product price or stock level in Tab A, Tab B instantly refetches and updates the storefront product cards, cart validation notices, and checkout totals without manual reload.

### 2. Concurrency Control & Conflict Resolution (`409 Version Conflict`)
- Every admin entity (products, categories, coupons, orders, settings) tracks a `version` integer.
- Updates send `expectedVersion`. If another tab or user modified the record concurrently, the API throws `ApiError(409)` (`VERSION_CONFLICT`).
- The UI catches this and opens `<ConflictDialog>`, allowing the user to either **Reload Latest** or **Overwrite Anyway**.

### 3. Role-Based Access Control (RBAC) & Audit Logging
- **Admin vs. Manager**:
  - **Admin**: Full access to all modules, settings, template editing, contact channels, user blocking, backup/restore.
  - **Manager**: Read-only access to catalog, orders, outbox, and chat. Mutation buttons (e.g. template edits, settings saves, user blocks) are disabled or guarded with 403 checks.
- **Audit Logging**: Every admin/manager mutation (create, update, delete, status change, bulk import, restore) writes an immutable audit log entry recording actor, timestamp, action, entity, and diff.

### 4. Live Storefront Synchronization & Cart Validation
- **Live Settings**: Store info, working hours, contact channels, VAT, low-stock threshold, and shipping methods are read from a unified settings query and applied instantly across headers, footers, checkout selectors, and invoice generators.
- **Cart & Checkout Validation**: When an admin deactivates a product, changes its price, or adjusts stock, any open cart or active checkout re-validates on visibility change and before place-order, displaying informative per-line notices and auto-adjusting coupons if minimum subtotals are no longer met.

### 5. Advanced Admin UI Components
- **Admin Layout & Navigation**: Fully responsive Sidebar, Topbar with Global Search (`Cmd/Ctrl + K`), Notifications dropdown, and AdminErrorBoundary.
- **Reusable Primitives**: `AdminPage`, `AdminTable`, `AdminFilters`, `StatusPill`, `StickySaveBar`, `ConfirmDialog`, `ConflictDialog`.
- **Specialized Modules**:
  - **Dashboard**: KPI metrics cards and lazy-loaded Recharts AreaChart for revenue analytics.
  - **Products List**: Saved filter presets, 5-second Undo delete toast, CSV validation modal with error inspection, bulk actions.
  - **Product Form**: Live slug uniqueness check, customer-facing preview link (`?preview=1`), version conflict handling, sticky save bar.
  - **Orders List**: Quick-view drawer, ALL-rows CSV export, filtering by payment & fulfillment status.
  - **Order Detail**: Version checks, timeline tracking, outbox preview.
  - **Users & Roles**: Role switching (Admin vs Manager), block/unblock, order history.
  - **Coupons**: Percentage/fixed, category/brand restrictions, minSubtotal, usage limits.
  - **Settings & Backup**: Store config, contact channels, template text editor (`hy`/`ru`) with variable hints, full JSON backup export & restore.

---

## Test Suite & Verification
- **Vitest Unit & Integration Tests**: 28 tests passing (`src/services/__tests__/mockApi.test.ts`, `src/services/__tests__/communication.test.ts`, `src/app/public/__tests__/CartCoupon.test.tsx`, `src/lib/__tests__/contact.test.ts`, `src/lib/__tests__/search.test.ts`, `src/lib/__tests__/pricing.test.ts`).
- **Build Verification**: Clean Vite compilation and zero TypeScript/ESLint errors.
