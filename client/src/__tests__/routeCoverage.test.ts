import fs from 'node:fs';
import path from 'node:path';
import { matchRoutes, type RouteObject } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { routes } from '../router';

function extractRoutesFromTable(
  routeList: RouteObject[],
  parentPath = '',
  parentLayouts: string[] = [],
): Array<{
  fullPath: string;
  isIndex: boolean;
  layouts: string[];
  rawRoute: RouteObject;
}> {
  const result: Array<{
    fullPath: string;
    isIndex: boolean;
    layouts: string[];
    rawRoute: RouteObject;
  }> = [];

  for (const r of routeList) {
    const isIndex = Boolean(r.index);
    let currentSegment = '';
    if (r.path) {
      currentSegment = r.path;
    }

    let nextFullPath = parentPath;
    if (currentSegment) {
      if (currentSegment.startsWith('/')) {
        nextFullPath = currentSegment;
      } else if (parentPath === '' || parentPath === '/') {
        nextFullPath = `/${currentSegment}`;
      } else {
        nextFullPath = `${parentPath}/${currentSegment}`;
      }
    } else if (isIndex && !nextFullPath) {
      nextFullPath = '/';
    }

    // Determine layout names
    const currentLayouts = [...parentLayouts];
    if (r.element && typeof r.element === 'object' && 'type' in r.element) {
      const typeName =
        typeof r.element.type === 'function'
          ? (r.element.type as { name?: string }).name || 'AnonymousLayout'
          : typeof r.element.type === 'string'
            ? r.element.type
            : 'CustomElement';
      if (
        typeName.includes('Layout') ||
        typeName === 'RootLayout' ||
        typeName === 'PublicLayout' ||
        typeName === 'AdminLayout'
      ) {
        currentLayouts.push(typeName);
      }
    }

    if (r.children && r.children.length > 0) {
      // If this route itself is also a destination (has index or element or lazy directly)
      if (isIndex) {
        result.push({
          fullPath: nextFullPath || '/',
          isIndex: true,
          layouts: currentLayouts,
          rawRoute: r,
        });
      }
      // Recurse children
      const childRoutes = extractRoutesFromTable(r.children, nextFullPath, currentLayouts);
      result.push(...childRoutes);
    } else {
      // Leaf route
      result.push({
        fullPath: nextFullPath || (isIndex ? '/' : ''),
        isIndex,
        layouts: currentLayouts,
        rawRoute: r,
      });
    }
  }

  return result;
}

describe('V8 route inventory', () => {
  it('matches every configured destination and verifies its inherited router fallbacks', () => {
    const discovered = extractRoutesFromTable(routes);
    expect(discovered.length).toBeGreaterThan(0);

    const matrix = discovered.map(({ fullPath, isIndex, rawRoute, layouts }) => {
      expect(fullPath).toMatch(/^\//);
      const sampleUrl = fullPath.replace(/:[^/]+/g, 'route-sample').replace('*', 'unmatched-sample');
      const matches = matchRoutes(routes, sampleUrl);
      expect(matches?.at(-1)?.route, sampleUrl).toBe(rawRoute);
      expect(matches?.some(({ route }) => route.HydrateFallback || route.hydrateFallbackElement), sampleUrl).toBe(true);
      expect(matches?.some(({ route }) => route.ErrorBoundary || route.errorElement), sampleUrl).toBe(true);
      expect(rawRoute.lazy || rawRoute.Component || rawRoute.element, sampleUrl).toBeTruthy();

      return {
        route: fullPath,
        isIndex,
        layout: layouts.join(' > '),
        load: rawRoute.lazy ? 'lazy' : 'eager',
        routerFallbacks: 'verified',
        browserVerification: 'see Playwright evidence',
      };
    });

    const paths = matrix.map(({ route }) => route);
    expect(new Set(paths).size).toBe(paths.length);
    const requiredCoreRoutes = [
      '/',
      '/catalog',
      '/category/:slug',
      '/brand/:slug',
      '/product/:slug',
      '/search',
      '/wishlist',
      '/compare',
      '/cart',
      '/checkout',
      '/account',
      '/account/orders',
      '/account/addresses',
      '/admin',
      '/admin/products',
      '/admin/orders',
      '/admin/reports/sales',
      '/admin/settings',
      '/admin/communication',
      '/admin/chats',
    ];

    for (const required of requiredCoreRoutes) {
      expect(paths).toContain(required);
    }

    // Write machine-readable matrix and evidence markdown to .evidence/
    const evidenceDir = path.resolve(process.cwd(), '.evidence');
    if (!fs.existsSync(evidenceDir)) {
      fs.mkdirSync(evidenceDir, { recursive: true });
    }

    fs.writeFileSync(
      path.join(evidenceDir, 'route-coverage-matrix.json'),
      JSON.stringify(matrix, null, 2),
      'utf-8',
    );

    const mdHeader = [
      '# LUMEX V8 route inventory',
      '',
      `Generated dynamically from \`src/router.tsx\` (${matrix.length} active routes). Router configuration verified. Browser evidence is recorded separately in LUMEX_V8_PROGRESS.md.`,
      '',
      '| Route | Index | Eager layouts | Load | Router fallbacks | Browser verification |',
      '|---|---|---|---|---|---|',
    ];

    const mdRows = matrix.map(
      (m) =>
        `| \`${m.route}\` | ${m.isIndex ? 'Yes' : 'No'} | ${m.layout} | ${m.load} | ${m.routerFallbacks} | ${m.browserVerification} |`,
    );

    fs.writeFileSync(
      path.join(evidenceDir, 'route-coverage-matrix.md'),
      [...mdHeader, ...mdRows, ''].join('\n'),
      'utf-8',
    );

    // Verify matrix count matches discovered routes count
    expect(matrix.length).toBe(discovered.length);
  });
});
