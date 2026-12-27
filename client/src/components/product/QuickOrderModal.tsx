import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Minus, Plus } from 'lucide-react';
import { z } from 'zod';
import { invalidateDomain } from '../../lib/queryKeys';
import { phoneSchema } from '../../lib/validation';
import { api } from '../../services/apiClient';
import { getLocalized } from '../../lib/utils';
import { ApiError, type Locale, type PublicProduct, type Order } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';

type QuickOrderModalProps = {
  product: PublicProduct;
  variantId?: string;
  /**
   * Authoritative unit price resolved by the parent from the engine's price card
   * (§38). When present the modal must NOT recompute a client-side delta, which
   * would disagree with the Pricing/Promotion engines. Falls back to the legacy
   * product+delta only in demo mode where no card exists.
   */
  unitPriceOverride?: number;
  /** Active gallery image for the selected configuration (variant-aware). */
  imageOverride?: string;
  isOpen: boolean;
  onClose: () => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
};

const quickOrderSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  phone: phoneSchema,
  comment: z.string().trim().max(300).optional(),
});

type QuickOrderValues = z.infer<typeof quickOrderSchema>;

export function QuickOrderModal({
  product,
  variantId,
  unitPriceOverride,
  imageOverride,
  isOpen,
  onClose,
  finalFocus,
}: QuickOrderModalProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const lang = useUiStore((s) => s.lang) as Locale;
  const user = useAuthStore((s) => s.user);
  const [qty, setQty] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<Order | null>(null);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  const name = getLocalized(product.name, lang);
  const variant = variantId
    ? product.variants?.find((v) => v.id === variantId)
    : undefined;
  const unitPrice = typeof unitPriceOverride === 'number'
    ? unitPriceOverride
    : Math.max(10, product.price + (variant?.priceDelta ?? 0));
  const thumbnail = imageOverride || product.images[0] || '';
  const availableStock = variant?.stock ?? product.stock;
  const maxStock = Math.max(1, availableStock);
  const isOutOfStock = availableStock <= 0;

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<QuickOrderValues>({
    resolver: zodResolver(quickOrderSchema),
    defaultValues: {
      name: user?.name || '',
      phone: user?.phone || '',
      comment: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    idempotencyKeyRef.current = crypto.randomUUID();
    setQty(1);
    setServerError(null);
    setSuccessOrder(null);
    reset({
      name: user?.name || '',
      phone: user?.phone || '',
      comment: '',
    });
  }, [isOpen, product.id, variantId, user?.name, user?.phone, reset]);

  useEffect(() => {
    setQty((prev) => Math.min(prev, maxStock));
  }, [maxStock]);

  const onSubmit = async (values: QuickOrderValues) => {
    if (isOutOfStock) {
      setServerError(t('checkout.errors.outOfStock'));
      return;
    }
    setSubmitting(true);
    setServerError(null);
    try {
      const order = await api.createOrder({
        ...(user?.id ? { userId: user.id } : {}),
        items: [
          {
            productId: product.id,
            ...(variant ? { variantId: variant.id } : {}),
            qty: Math.min(qty, availableStock),
          },
        ],
        customer: {
          name: values.name,
          phone: values.phone,
        },
        shipping: {
          region: 'yerevan',
          city: t('purchase.defaultCity'),
          address: t('checkout.delivery.pickupAddress'),
          method: 'pickup',
        },
        payment: 'cash_on_delivery',
        note: values.comment,
        idempotencyKey: idempotencyKeyRef.current,
      });
      setSuccessOrder(order);
      invalidateDomain(queryClient, 'orderChanged', { entityId: order.id });
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setServerError(err.message || t('common.error'));
      } else {
        setServerError(t('common.error'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSuccessOrder(null);
    setServerError(null);
    setQty(1);
    reset({
      name: user?.name || '',
      phone: user?.phone || '',
      comment: '',
    });
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent fullScreenMobile width="lg" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle className="font-heading text-h4 text-ink">
            {t('quickOrder.title')}
          </DialogTitle>
        </DialogHeader>

        {successOrder ? (
          <>
          <DialogBody className="items-center gap-4 py-5 text-center">
            <div className="mx-auto flex size-16 items-center justify-center rounded-full border border-lime-200 bg-lime-50 text-lime-700">
              <CheckCircle2 className="size-9" strokeWidth={1.75} />
            </div>
            <div className="space-y-2">
              <h2 className="font-heading text-h2 font-extrabold tracking-[-0.025em] text-ink">
                {t('quickOrder.successTitle')}
              </h2>
              <p className="text-small text-ink-muted">
                {t('quickOrder.successDesc')}
              </p>
              <p className="pt-2 font-mono text-small font-semibold text-ink tabular-nums">
                {successOrder.id}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Button type="button" onClick={handleClose}>
                {t('common.close')}
              </Button>
            </div>
          </DialogBody>
          </>
        ) : (
          <>
          <DialogBody className="gap-5 pt-0">
            <div className="flex items-center gap-3 rounded-card border border-border-subtle bg-surface-muted p-3">
              <div className="size-16 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                <LumexImage
                  src={thumbnail}
                  alt={name}
                  fit="contain"
                  sizes="64px"
                  className="size-full"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="line-clamp-2 text-small font-semibold text-ink">
                  {name}
                </p>
                {variant && (
                  <p className="text-caption text-ink-muted">
                    {getLocalized(variant.label, lang)}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Money amount={unitPrice} className="font-bold text-ink" />
                  <div className="flex items-center gap-1 rounded-control border border-border-strong bg-surface p-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('product.decreaseQty')}
                      className="size-8 rounded-control no-underline motion-reduce:transition-none sm:size-7 [@media(pointer:coarse)]:size-11"
                      disabled={qty <= 1}
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                    >
                      <Minus className="size-3.5" />
                    </Button>
                    <span className="w-6 text-center text-small font-semibold tabular-nums">
                      {qty}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('product.increaseQty')}
                      className="size-8 rounded-control no-underline motion-reduce:transition-none sm:size-7 [@media(pointer:coarse)]:size-11"
                      disabled={qty >= maxStock}
                      onClick={() => setQty((q) => Math.min(maxStock, q + 1))}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            <form id="quick-order-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="quick-name">{t('quickOrder.name')}</Label>
                <Input
                  id="quick-name"
                  {...register('name')}
                  placeholder={t('quickOrder.name')}
                />
                {errors.name && (
                  <p className="text-caption text-status-danger">
                    {t(errors.name.message || 'validation.required')}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="quick-phone">{t('quickOrder.phone')}</Label>
                <Input
                  id="quick-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  {...register('phone')}
                  placeholder="+374..."
                />
                {errors.phone && (
                  <p className="text-caption text-status-danger">
                    {t(errors.phone.message || 'validation.required')}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="quick-comment">{t('quickOrder.comment')}</Label>
                <Input
                  id="quick-comment"
                  {...register('comment')}
                  placeholder={t('quickOrder.commentPlaceholder')}
                />
              </div>

              {serverError && (
                <div className="rounded-control border border-status-danger/30 bg-status-danger/10 p-3 text-small text-status-danger">
                  {serverError}
                </div>
              )}
            </form>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={handleClose}
              disabled={submitting}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="quick-order-form" loading={submitting}>
              {t('quickOrder.submit')}
            </Button>
          </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
