import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Loader2, Minus, Plus, ShoppingBag } from 'lucide-react';
import { z } from 'zod';
import { phoneSchema } from '../../lib/validation';
import { api } from '../../services/apiClient';
import { getLocalized, formatAmd } from '../../lib/utils';
import type { Locale, Product, Order } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { LumexImage } from '../common/LumexImage';
import { Money } from '../common/Money';

type QuickOrderModalProps = {
  product: Product;
  isOpen: boolean;
  onClose: () => void;
};

const quickOrderSchema = z.object({
  name: z.string().trim().min(2, { message: 'validation.required' }),
  phone: phoneSchema,
  comment: z.string().trim().max(300).optional(),
});

type QuickOrderValues = z.infer<typeof quickOrderSchema>;

export function QuickOrderModal({
  product,
  isOpen,
  onClose,
}: QuickOrderModalProps) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [qty, setQty] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [successOrder, setSuccessOrder] = useState<Order | null>(null);

  const name = getLocalized(product.name, lang);
  const maxStock = Math.max(1, product.stock);

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
  } = useForm<QuickOrderValues>({
    resolver: zodResolver(quickOrderSchema),
    defaultValues: {
      name: '',
      phone: '',
      comment: '',
    },
  });

  const onSubmit = async (values: QuickOrderValues) => {
    setSubmitting(true);
    setServerError(null);
    try {
      const order = await api.createOrder({
        items: [{ productId: product.id, qty }],
        customer: {
          name: values.name,
          phone: values.phone,
        },
        shipping: {
          region: 'yerevan',
          city: 'Երևան',
          address: 'Ինքնաառաքում խանութից',
          method: 'pickup',
        },
        payment: 'cash_on_delivery',
        note: values.comment,
      });
      setSuccessOrder(order);
    } catch (err: any) {
      setServerError(err?.message || t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSuccessOrder(null);
    setServerError(null);
    setQty(1);
    reset();
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold text-lumex-graphite">
            {t('quickOrder.title')}
          </DialogTitle>
        </DialogHeader>

        {successOrder ? (
          <div className="space-y-6 py-6 text-center">
            <div className="mx-auto flex size-16 items-center justify-center rounded-full bg-lumex-success/15 text-lumex-success">
              <CheckCircle2 className="size-10" />
            </div>
            <div className="space-y-1">
              <h3 className="font-heading text-xl font-bold text-lumex-graphite">
                {t('quickOrder.successTitle')}
              </h3>
              <p className="text-small text-lumex-stone">
                {t('quickOrder.successDesc')}
              </p>
              <p className="pt-2 font-mono text-base font-semibold text-lumex-amber-hover">
                {successOrder.id}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Button
                type="button"
                onClick={handleClose}
                className="bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover"
              >
                {t('common.close')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex items-center gap-3 rounded-lg border border-lumex-mist bg-lumex-sand p-3">
              <div className="size-16 shrink-0 overflow-hidden rounded-md bg-white">
                <LumexImage
                  src={product.images[0] || ''}
                  alt={name}
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h4 className="line-clamp-2 text-small font-semibold text-lumex-graphite">
                  {name}
                </h4>
                <div className="flex items-center justify-between">
                  <Money amount={product.price} className="font-bold text-lumex-graphite" />
                  <div className="flex items-center gap-1.5 rounded-md border border-lumex-mist bg-white p-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-6 rounded"
                      disabled={qty <= 1}
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                    >
                      <Minus className="size-3" />
                    </Button>
                    <span className="w-6 text-center font-mono text-small font-medium">
                      {qty}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-6 rounded"
                      disabled={qty >= maxStock}
                      onClick={() => setQty((q) => Math.min(maxStock, q + 1))}
                    >
                      <Plus className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="quick-name">{t('quickOrder.name')}</Label>
                <Input
                  id="quick-name"
                  {...register('name')}
                  placeholder={t('quickOrder.name')}
                />
                {errors.name && (
                  <p className="text-caption text-lumex-error">
                    {t(errors.name.message || 'validation.required')}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="quick-phone">{t('quickOrder.phone')}</Label>
                <Input
                  id="quick-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  {...register('phone')}
                  placeholder="+374..."
                />
                {errors.phone && (
                  <p className="text-caption text-lumex-error">
                    {t(errors.phone.message || 'validation.required')}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="quick-comment">{t('quickOrder.comment')}</Label>
                <Input
                  id="quick-comment"
                  {...register('comment')}
                  placeholder="..."
                />
              </div>

              {serverError && (
                <div className="rounded-md bg-lumex-error/10 p-3 text-small text-lumex-error">
                  {serverError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClose}
                  disabled={submitting}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="bg-lumex-amber text-lumex-graphite hover:bg-lumex-amber-hover"
                >
                  {submitting && <Loader2 className="size-4 animate-spin mr-2" />}
                  {t('quickOrder.submit')}
                </Button>
              </div>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
