import { z } from 'zod';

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

export const productFormSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2, { message: 'validation.required' })
    .regex(/^[a-z0-9-]+$/, { message: 'validation.slugFormat' }),
  name: localizedStringSchema,
  description: localizedStringSchema,
  price: z.number().positive({ message: 'validation.pricePositive' }),
  oldPrice: z.number().positive().optional(),
  categoryId: z.string().min(1, { message: 'validation.required' }),
  brandId: z.string().min(1, { message: 'validation.required' }),
  images: z
    .array(z.string().url({ message: 'validation.urlInvalid' }))
    .min(1, { message: 'validation.minOneImage' }),
  specs: z
    .array(productSpecSchema)
    .min(1, { message: 'validation.minOneSpec' }),
  stock: z.number().int().min(0, { message: 'validation.stockNonNegative' }),
  sku: z.string().trim().min(2, { message: 'validation.required' }),
  active: z.boolean(),
});

export const orderFormSchema = z.object({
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
    address: z.string().trim().min(4, { message: 'validation.required' }),
    method: z.enum(['courier', 'pickup']),
  }),
  payment: z.enum(['cash_on_delivery', 'bank_transfer']),
  couponCode: z.string().trim().optional(),
  note: z.string().trim().max(500).optional(),
});

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { message: 'validation.required' }),
});

export const registerFormSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
export type OrderFormValues = z.infer<typeof orderFormSchema>;
export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type RegisterFormValues = z.infer<typeof registerFormSchema>;
