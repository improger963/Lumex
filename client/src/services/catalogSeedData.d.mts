import type { Brand, Category, LocalizedString } from './types';

export declare const SEED_CATEGORIES: Category[];
export declare const SEED_BRANDS: Brand[];
export declare const CATEGORY_TOOL_TEMPLATES: Record<
  string,
  LocalizedString & {
    basePrice: number;
    typeHy?: string;
    typeRu?: string;
    specHy?: string;
    specRu?: string;
  }
>;
export declare const SERIES_CODES: string[];
