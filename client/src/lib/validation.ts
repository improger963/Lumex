import { z } from 'zod';
import { computeRawDiscountedPrice } from './pricing';
import type { ProductAttributes } from '../services/types';

/**
 * Armenian phone validation:
 * Accepts +374XXXXXXXX or 0XXXXXXXX (with optional spaces, dashes, or parentheses),
 * normalizing to +374XXXXXXXX.
 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/[\s\-()]/g, ''))
  .refine((val) => /^(?:\+374|0)\d{8}$/.test(val), {
    message: 'validation.phoneInvalid',
  })
  .transform((val) => (val.startsWith('0') ? `+374${val.slice(1)}` : val));

export const emailSchema = z
  .string()
  .trim()
  .email({ message: 'validation.emailInvalid' });

export const passwordSchema = z
  .string()
  .min(8, { message: 'validation.passwordMin' });

export const localizedStringSchema = z.object({
  hy: z.string().trim().min(1, { message: 'validation.required' }),
  ru: z.string().trim().min(1, { message: 'validation.required' }),
});

export const productSpecSchema = z.object({
  key: localizedStringSchema,
  value: localizedStringSchema,
});

const imageUrlOrDataSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      val.startsWith('data:image/') ||
      val.startsWith('/') ||
      /^https?:\/\/.+/.test(val),
    { message: 'validation.urlInvalid' },
  );

const optionalLocalizedSchema = z
  .object({
    hy: z.string().trim(),
    ru: z.string().trim(),
  })
  .optional();

function validateProductRules(data: {
  originalPrice: number;
  discountType: 'none' | 'percent' | 'fixed';
  discountValue?: number;
  discountStartsAt?: string;
  discountEndsAt?: string;
  leadTimeDays?: { min?: number; max?: number };
}, ctx: z.RefinementCtx, allowZeroPrice = false) {
    if (!Number.isFinite(data.originalPrice) || (allowZeroPrice ? data.originalPrice < 0 : data.originalPrice <= 0)) {
      ctx.addIssue({ code: 'custom', path: ['originalPrice'], message: 'validation.pricePositive' });
    }
    if (data.discountType !== 'none') {
      if (data.discountValue === undefined || !Number.isFinite(data.discountValue) || data.discountValue <= 0) {
        ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'admin.products.pricing.invalidDiscountValue' });
      } else if (data.discountType === 'percent' && (data.discountValue < 1 || data.discountValue > 100)) {
        ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'admin.products.pricing.discountPercentRange' });
      } else if (data.discountType === 'fixed' && data.discountValue >= data.originalPrice) {
        ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'admin.products.pricing.discountFixedMax' });
      } else if (Number.isFinite(data.originalPrice) && data.originalPrice > 0) {
        const discounted = computeRawDiscountedPrice(data.originalPrice, { type: data.discountType, value: data.discountValue });
        if (discounted <= 0 || discounted >= data.originalPrice) {
          ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'admin.products.pricing.invalidDiscountedPrice' });
        }
      }
      if (data.discountStartsAt && data.discountEndsAt) {
        const start = Date.parse(data.discountStartsAt);
        const end = Date.parse(data.discountEndsAt);
        if (Number.isFinite(start) && Number.isFinite(end) && end <= start) {
          ctx.addIssue({ code: 'custom', path: ['discountEndsAt'], message: 'admin.products.pricing.discountEndBeforeStart' });
        }
      }
    }
    const { min, max } = data.leadTimeDays ?? {};
    if (min !== undefined || max !== undefined) {
      if (min === undefined || max === undefined) ctx.addIssue({ code: 'custom', path: ['leadTimeDays', min === undefined ? 'min' : 'max'], message: 'validation.required' });
      else if (min > max) ctx.addIssue({ code: 'custom', path: ['leadTimeDays', 'min'], message: 'delivery.admin.leadRangeInvalid' });
    }
}

export const productFormSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(2, { message: 'validation.required' })
      .regex(/^[a-z0-9-]+$/, { message: 'validation.slugFormat' }),
    name: localizedStringSchema,
    description: localizedStringSchema,
    barcode: z.string().trim().max(64).optional(),
    cost: z
      .number({ message: 'admin.products.pricing.costRequired' })
      .positive({ message: 'admin.products.pricing.costRequired' }),
    markupPercent: z
      .number({ message: 'admin.products.pricing.invalidMarkup' })
      .min(0, { message: 'admin.products.pricing.invalidMarkup' })
      .max(500, { message: 'admin.products.pricing.invalidMarkup' }),
    wholesalePrice: z
      .number({ message: 'admin.products.pricing.invalidWholesalePrice' })
      .int({ message: 'admin.products.pricing.invalidWholesalePrice' })
      .min(0, { message: 'admin.products.pricing.invalidWholesalePrice' })
      .optional(),
    vipPrice: z
      .number({ message: 'admin.products.pricing.invalidWholesalePrice' })
      .int({ message: 'admin.products.pricing.invalidWholesalePrice' })
      .min(0, { message: 'admin.products.pricing.invalidWholesalePrice' })
      .optional(),
    originalPrice: z
      .number({ message: 'validation.pricePositive' })
      .positive({ message: 'validation.pricePositive' }),
    discountType: z.enum(['none', 'percent', 'fixed']),
    discountValue: z
      .number({ message: 'admin.products.pricing.invalidDiscountValue' })
      .optional(),
    discountStartsAt: z.string().optional(),
    discountEndsAt: z.string().optional(),
    discountActive: z.boolean(),
    categoryId: z.string().min(1, { message: 'validation.required' }),
    brandId: z.string().min(1, { message: 'validation.required' }),
    images: z
      .array(imageUrlOrDataSchema)
      .min(1, { message: 'validation.minOneImage' })
      .max(6),
    specs: z
      .array(productSpecSchema)
      .min(1, { message: 'validation.minOneSpec' }),
    stock: z.number().int().min(0, { message: 'validation.stockNonNegative' }),
    lowStockThreshold: z
      .number()
      .int()
      .min(0, { message: 'validation.stockNonNegative' })
      .optional(),
    variants: z
      .array(
        z.object({
          id: z.string().min(1),
          label: localizedStringSchema,
          priceDelta: z.number().finite().optional(),
          stock: z
            .number()
            .int()
            .min(0, { message: 'validation.stockNonNegative' })
            .optional(),
          skuSuffix: z.string().trim().optional(),
        }),
      )
      .optional(),
    sku: z.string().trim().min(2, { message: 'validation.required' }),
    active: z.boolean(),
    availabilityType: z
      .union([
        z.enum(['in_stock', 'on_order', 'out_of_stock', 'discontinued']),
        z.literal(''),
      ])
      .optional(),
    leadTimeDays: z
      .object({
        min: z
          .number()
          .int()
          .min(0, { message: 'delivery.admin.leadRangeInvalid' })
          .max(365, { message: 'delivery.admin.leadRangeInvalid' })
          .optional(),
        max: z
          .number()
          .int()
          .min(0, { message: 'delivery.admin.leadRangeInvalid' })
          .max(365, { message: 'delivery.admin.leadRangeInvalid' })
          .optional(),
      })
      .optional(),
    handlingDays: z
      .number()
      .int()
      .min(0, { message: 'delivery.admin.handlingRangeInvalid' })
      .max(60, { message: 'delivery.admin.handlingRangeInvalid' })
      .optional(),
    pickupReady: z.boolean().optional(),
    seo: z
      .object({
        title: optionalLocalizedSchema,
        description: optionalLocalizedSchema,
      })
      .optional(),
  })
  .superRefine((data, ctx) => validateProductRules(data, ctx));

// The HTTP catalog does not require invented display specs, images, a brand,
// or translated descriptions to save an incomplete draft. Publication-specific
// category attributes are validated against the loaded definitions in the editor.
export const productEditorSchema = productFormSchema.safeExtend({
  slug: z.string().trim().regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/, { message: 'validation.slugFormat' }).max(200, { message: 'productEditor.invalidValue' }),
  name: z.object({ hy: z.string().trim().min(1, { message: 'validation.required' }).max(220, { message: 'productEditor.invalidValue' }), ru: z.string().trim().max(220, { message: 'productEditor.invalidValue' }) }),
  description: z.object({ hy: z.string().trim().max(20000, { message: 'productEditor.invalidValue' }), ru: z.string().trim().max(20000, { message: 'productEditor.invalidValue' }) }),
  cost: z.number({ message: 'admin.products.pricing.costRequired' }).min(0, { message: 'admin.products.pricing.costRequired' }),
  categoryId: z.string(),
  brandId: z.string(),
  images: z.array(imageUrlOrDataSchema).max(6),
  specs: z.array(z.object({ key: z.object({ hy: z.string(), ru: z.string() }), value: z.object({ hy: z.string(), ru: z.string() }) })),
  sku: z.string().trim().min(1, { message: 'validation.required' }).max(90, { message: 'productEditor.invalidValue' }).regex(/^[A-Za-z0-9._\-/]+$/, { message: 'productEditor.invalidValue' }),
  attributes: z.custom<ProductAttributes>().optional(),
});

export const productDraftSchema = z.object({
  ...productEditorSchema.shape,
  originalPrice: z.number({ message: 'validation.pricePositive' }).min(0, { message: 'validation.pricePositive' }),
}).superRefine((data, context) => validateProductRules(data, context, true));

export const categoryFormSchema = z.object({
  name: localizedStringSchema,
  slug: z
    .string()
    .trim()
    .min(2, { message: 'validation.required' })
    .regex(/^[a-z0-9-]+$/, { message: 'validation.slugFormat' }),
  parentId: z.string().nullable(),
  image: imageUrlOrDataSchema.optional().or(z.literal('')),
});

export const brandFormSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  slug: z
    .string()
    .trim()
    .min(2, { message: 'validation.required' })
    .regex(/^[a-z0-9-]+$/, { message: 'validation.slugFormat' }),
  logo: imageUrlOrDataSchema.optional().or(z.literal('')),
});

export const couponFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, { message: 'admin.coupons.errors.codeMin' })
      .transform((v) => v.toUpperCase()),
    type: z.enum(['percent', 'fixed']),
    value: z.number().positive({ message: 'validation.pricePositive' }),
    minSubtotal: z.number().min(0).optional(),
    usageLimit: z.number().int().positive().optional(),
    perUserLimit: z.number().int().positive().optional(),
    expiresAt: z.string().optional(),
    active: z.boolean(),
  })
  .refine(
    (data) => data.type !== 'percent' || (data.value >= 1 && data.value <= 100),
    {
      path: ['value'],
      message: 'admin.coupons.errors.percentRange',
    },
  );

const optionalUrlSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || /^https?:\/\/.+/.test(val), {
    message: 'validation.urlInvalid',
  })
  .optional();

const dayInputSchema = z
  .number()
  .int()
  .min(0, { message: 'delivery.admin.rangeInvalid' })
  .max(365, { message: 'delivery.admin.rangeInvalid' });

export const settingsFormSchema = z.object({
  // Legacy identity is retained in API records, but edited only through CMS.
  storeName: z.object({ hy: z.string(), ru: z.string() }),
  tagline: z.object({ hy: z.string(), ru: z.string() }),
  contactPhone: phoneSchema,
  contactEmail: emailSchema,
  address: localizedStringSchema,
  // BUG-011: no `workingHours` field — the storefront hours text is generated
  // server-side from the structured schedule below (communication.businessHours),
  // so the form no longer carries a redundant hand-typed hy/ru copy.
  // No min(1): the server accepts an empty regions list, and deleting the
  // last region is a valid owner decision (BUG-008). The delivery engine then
  // simply stops quoting region courier for a store with no regions.
  regions: z.array(
    z.object({
      id: z.string().min(1),
      name: localizedStringSchema,
      shippingCost: z.number().min(0, { message: 'validation.stockNonNegative' }),
      freeAbove: z.number().min(0).max(100000000),
      enabled: z.boolean(),
      methodId: z.enum(['yerevan_courier', 'regions_courier']).optional(),
      transitDays: z.object({ min: dayInputSchema, max: dayInputSchema })
        .refine((range) => range.min <= range.max, { path: ['max'], message: 'delivery.admin.rangeInvalid' }),
    }),
  ).refine((zones) => new Set(zones.map((zone) => zone.id)).size === zones.length, { message: 'delivery.admin.rangeInvalid' }),
  pickupEnabled: z.boolean(),
  socialLinks: z.object({
    instagram: optionalUrlSchema,
    facebook: optionalUrlSchema,
    telegram: optionalUrlSchema,
  }),
  wholesaleDiscountPercent: z
    .number({ message: 'admin.settings.pricing.invalidTier' })
    .int({ message: 'admin.settings.pricing.invalidTier' })
    .min(0, { message: 'admin.settings.pricing.invalidTier' })
    .max(100, { message: 'admin.settings.pricing.invalidTier' })
    .optional(),
  vipDiscountPercent: z
    .number({ message: 'admin.settings.pricing.invalidTier' })
    .int({ message: 'admin.settings.pricing.invalidTier' })
    .min(0, { message: 'admin.settings.pricing.invalidTier' })
    .max(100, { message: 'admin.settings.pricing.invalidTier' })
    .optional(),
  wholesaleMinOrderValue: z
    .number({ message: 'admin.settings.pricing.invalidMinOrder' })
    .int({ message: 'admin.settings.pricing.invalidMinOrder' })
    .min(0, { message: 'admin.settings.pricing.invalidMinOrder' })
    .optional(),
  volumeTiers: z
    .array(
      z.object({
        minQty: z
          .number({ message: 'admin.settings.pricing.invalidVolumeTier' })
          .int({ message: 'admin.settings.pricing.invalidVolumeTier' })
          .min(2, { message: 'admin.settings.pricing.invalidVolumeTier' })
          .max(1000000, { message: 'admin.settings.pricing.invalidVolumeTier' }),
        percent: z
          .number({ message: 'admin.settings.pricing.invalidVolumeTier' })
          .int({ message: 'admin.settings.pricing.invalidVolumeTier' })
          .min(1, { message: 'admin.settings.pricing.invalidVolumeTier' })
          .max(100, { message: 'admin.settings.pricing.invalidVolumeTier' }),
      }),
    )
    .max(5, { message: 'admin.settings.pricing.invalidVolumeTier' })
    .optional(),
  delivery: z
    .object({
      cutoffTime: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, {
          message: 'delivery.admin.cutoffInvalid',
        }),
      workingDays: z.array(z.number().int().min(0).max(6)),
      holidays: z.array(
        z.string().regex(/^\d{4}-\d{2}-\d{2}$/, {
          message: 'delivery.admin.holidayInvalid',
        }),
      ),
      handlingDaysMin: dayInputSchema,
      handlingDaysMax: dayInputSchema,
      defaultLeadMin: dayInputSchema,
      defaultLeadMax: dayInputSchema,
      pickupReadyMin: dayInputSchema,
      pickupReadyMax: dayInputSchema,
      allowOnOrderPurchases: z.boolean(),
      splitShipments: z.boolean(),
    })
    .superRefine((val, ctx) => {
      const pairs = [
        ['handlingDaysMin', 'handlingDaysMax'],
        ['defaultLeadMin', 'defaultLeadMax'],
        ['pickupReadyMin', 'pickupReadyMax'],
      ] as const;
      for (const [minKey, maxKey] of pairs) {
        if (val[minKey] > val[maxKey]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [maxKey],
            message: 'delivery.admin.rangeInvalid',
          });
        }
      }
    })
    .optional(),
  enabledPaymentMethods: z
    .array(
      z.enum([
        'cash_on_delivery',
        'card_on_delivery',
        'bank_transfer',
        'idram',
        'telcell',
        'arca_online',
      ]),
    )
    .optional(),
  defaultLowStockThreshold: z.number().int().min(0).max(100).optional(),
  vatRate: z.number().min(0).max(50).optional(),
  /**
   * Phase 05 §10: the tax regime lives in the `finance` block, which is what
   * `StoreSettingsService` mirrors into the top-level `vatRate` and syncs into
   * `TaxConfiguration`. The form therefore carries the mode alongside the rate,
   * so the saved rate can never be silently dropped by an inactive mode.
   */
  taxMode: z.enum(['vat', 'turnover', 'none']).optional(),
  communication: z
    .object({
      telegram: z.object({
        enabled: z.boolean(),
        username: z.string().trim(),
      }),
      viber: z.object({
        enabled: z.boolean(),
        number: z.string().trim(),
      }),
      whatsapp: z.object({
        enabled: z.boolean(),
        number: z.string().trim(),
      }),
      defaultGreeting: z.object({
        hy: z.string().trim(),
        ru: z.string().trim(),
      }),
      businessHours: z
        .object({
          start: z
            .string()
            .trim()
            .regex(/^\d{2}:\d{2}$/, { message: 'comm.validation.timeFormat' }),
          end: z
            .string()
            .trim()
            .regex(/^\d{2}:\d{2}$/, { message: 'comm.validation.timeFormat' }),
          workDays: z.array(z.number().int().min(0).max(6)).min(1),
          timezone: z.string().trim().min(1),
        })
        .optional(),
    })
    .optional(),
});

export const orderFormSchema = z
  .object({
    customer: z.object({
      name: z.string().trim().min(2, { message: 'validation.required' }),
      phone: phoneSchema,
      email: z
        .string()
        .trim()
        .email({ message: 'validation.emailInvalid' })
        .optional()
        .or(z.literal('')),
    }),
    shipping: z.object({
      region: z.string().min(1, { message: 'validation.required' }),
      city: z.string().trim().min(2, { message: 'validation.required' }),
      street: z.string().trim().optional(),
      building: z.string().trim().optional(),
      apartment: z.string().trim().optional(),
      address: z.string().trim(),
      notes: z.string().trim().max(300).optional(),
      method: z.enum([
        'yerevan_courier',
        'regions_courier',
        'pickup',
        'courier',
      ]),
    }),
    payment: z.enum([
      'cash_on_delivery',
      'card_on_delivery',
      'bank_transfer',
      'idram',
      'telcell',
      'arca_online',
    ]),
    couponCode: z.string().trim().optional(),
    note: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.shipping.method !== 'pickup') {
      const combined = [
        data.shipping.street,
        data.shipping.building,
        data.shipping.address,
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (combined.length < 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['shipping', 'address'],
          message: 'validation.required',
        });
      }
    }
  });

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: 'validation.required' }),
});

export const registerFormSchema = z
  .object({
    name: z.string().trim().min(2, { message: 'validation.required' }),
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, { message: 'validation.required' }),
    acceptTerms: z.boolean().refine((val) => val === true, {
      message: 'auth.register.errors.termsRequired',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'auth.register.errors.passwordMismatch',
  });

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

// Mirrors the server contract (ResetPasswordRequest): the token is a 48-char
// hex string, and the password policy is config('lumex.auth.password') —
// min 10, mixed case, at least one digit by default.
export const resetPasswordSchema = z
  .object({
    token: z.string().length(48, { message: 'auth.reset.errors.tokenInvalid' }),
    password: z
      .string()
      .min(10, { message: 'auth.reset.errors.passwordPolicy' })
      .refine((val) => /\p{Ll}/u.test(val) && /\p{Lu}/u.test(val), {
        message: 'auth.reset.errors.passwordPolicy',
      })
      .refine((val) => /\d/.test(val), {
        message: 'auth.reset.errors.passwordPolicy',
      }),
    confirmPassword: z.string().min(1, { message: 'validation.required' }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'auth.register.errors.passwordMismatch',
  });

export const profileSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  phone: phoneSchema,
});

export const addressSchema = z.object({
  label: z.string().trim().min(1, { message: 'validation.required' }),
  recipientName: z.string().trim().min(2, { message: 'validation.required' }),
  phone: phoneSchema,
  region: z.string().min(1, { message: 'validation.required' }),
  city: z.string().trim().min(2, { message: 'validation.required' }),
  street: z.string().trim().optional(),
  building: z.string().trim().optional(),
  apartment: z.string().trim().optional(),
  address: z.string().trim().min(4, { message: 'validation.required' }),
  isDefault: z.boolean(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, { message: 'validation.required' }),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, { message: 'validation.required' }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'auth.register.errors.passwordMismatch',
  });

export const reviewFormSchema = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional(),
  comment: z.string().trim().min(5, { message: 'validation.required' }).max(1000),
});

export const callbackFormSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  phone: phoneSchema,
  topic: z.string().trim().max(120).optional(),
  message: z.string().trim().max(500).optional(),
});

export const backInStockSchema = z.object({
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal('')),
});

export const newsletterSchema = z.object({
  email: emailSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, { message: 'validation.required' }),
});

export const stockAdjustmentSchema = z.object({
  delta: z.number().int().min(-1_000_000).max(1_000_000).refine((v) => v !== 0, { message: 'validation.required' }),
  reason: z.enum(['restock', 'deduction', 'damage', 'correction']),
  note: z.string().trim().min(3, { message: 'retail.fieldError' }).max(300),
  variantId: z.string().optional(),
}).refine((value) => value.reason === 'correction' || (value.reason === 'restock' ? value.delta > 0 : value.delta < 0),
  { message: 'retail.errors.INVALID_STOCK', path: ['delta'] });

/**
 * Variant editor dialog (admin). The selling price is absolute AMD and the
 * service layer converts it to the engine's signed delta off the base price;
 * an empty cost input yields `null`, which the server reads as "clear".
 */
export const productVariantSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, { message: 'validation.required' })
    .max(90)
    .regex(/^[A-Za-z0-9._\-/]+$/, { message: 'productEditor.invalidValue' }),
  color: z.string().trim().max(80, { message: 'productEditor.invalidValue' }).optional(),
  finish: z.string().trim().max(80, { message: 'productEditor.invalidValue' }).optional(),
  size: z.string().trim().max(80, { message: 'productEditor.invalidValue' }).optional(),
  // Swatch colour for professional selectors. Empty string means "no swatch" and
  // is sent as null so the server clears it (matches ProductVariantRequest).
  colorHex: z
    .string()
    .trim()
    .regex(/^#?[0-9a-fA-F]{6}$/, { message: 'productEditor.invalidValue' })
    .or(z.literal(''))
    .optional(),
  price: z.number({ message: 'validation.required' }).min(0, { message: 'validation.pricePositive' }),
  cost: z.number().min(0, { message: 'validation.required' }).nullable(),
  // A variant is a sellable of its own, so it carries its own scannable code (§8).
  // Empty means "none" and is sent as null so the server clears it.
  barcode: z.string().trim().max(64, { message: 'productEditor.invalidValue' }).optional(),
  // The variant's own typed specification overrides (§3); the parent's values stay
  // inherited and are never copied into these rows.
  attributes: z.custom<ProductAttributes>().optional(),
  isActive: z.boolean(),
  images: z.array(z.string()).max(6),
});
export type ProductVariantFormValues = z.infer<typeof productVariantSchema>;

export const chatVisitorStartSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  contact: z
    .string()
    .trim()
    .refine(
      (val) =>
        emailSchema.safeParse(val).success || phoneSchema.safeParse(val).success,
      { message: 'comm.chat.contactInvalid' },
    ),
});

export const chatMessageSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, { message: 'validation.required' })
    .max(2000, { message: 'comm.chat.maxLenError' }),
});

export const notificationTemplateSchema = z.object({
  emailSubject: localizedStringSchema,
  emailBody: localizedStringSchema,
  smsBody: localizedStringSchema,
});

export type ProductFormValues = z.infer<typeof productEditorSchema>;
export type CategoryFormValues = z.infer<typeof categoryFormSchema>;
export type BrandFormValues = z.infer<typeof brandFormSchema>;
export type CouponFormValues = z.infer<typeof couponFormSchema>;
export type SettingsFormValues = z.infer<typeof settingsFormSchema>;
export type OrderFormValues = z.infer<typeof orderFormSchema>;
export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>;
export type ProfileFormValues = z.infer<typeof profileSchema>;
export type AddressFormValues = z.infer<typeof addressSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
export type ReviewFormValues = z.infer<typeof reviewFormSchema>;
export type CallbackFormValues = z.infer<typeof callbackFormSchema>;
export type BackInStockFormValues = z.infer<typeof backInStockSchema>;
export type NewsletterFormValues = z.infer<typeof newsletterSchema>;
export type DeleteAccountFormValues = z.infer<typeof deleteAccountSchema>;
export type StockAdjustmentFormValues = z.infer<typeof stockAdjustmentSchema>;
export type ChatVisitorStartValues = z.infer<typeof chatVisitorStartSchema>;
export type ChatMessageValues = z.infer<typeof chatMessageSchema>;
export type NotificationTemplateValues = z.infer<typeof notificationTemplateSchema>;
