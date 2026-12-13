import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { DEFAULT_BRAND_NAME, DEFAULT_TITLE_TEMPLATE } from './brand';

/**
 * React-level carrier for the admin-managed brand so `usePageSeo` can resolve
 * document titles without importing the content hooks (which import `seo.ts`
 * themselves). `PublicLayout` feeds it from `useSiteBrand()`.
 */
export type BrandContextValue = {
  brandName: string;
  legalName: string;
  taxId: string;
  titleTemplate: string;
};

const FALLBACK_BRAND_CONTEXT: BrandContextValue = {
  brandName: DEFAULT_BRAND_NAME,
  legalName: DEFAULT_BRAND_NAME,
  taxId: '',
  titleTemplate: DEFAULT_TITLE_TEMPLATE,
};

const BrandContext = createContext<BrandContextValue>(FALLBACK_BRAND_CONTEXT);

export function BrandProvider({
  value,
  children,
}: {
  value: BrandContextValue;
  children: ReactNode;
}) {
  const memoized = useMemo(
    () => value,
    [value.brandName, value.legalName, value.taxId, value.titleTemplate],
  );
  return <BrandContext.Provider value={memoized}>{children}</BrandContext.Provider>;
}

export function useBrand(): BrandContextValue {
  return useContext(BrandContext);
}
