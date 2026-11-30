import { memo, useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Loader2, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { PageTransition } from '../../../components/common/PageTransition';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Checkbox } from '../../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Skeleton } from '../../../components/ui/skeleton';
import {
  useCreateAddress,
  useDeleteAddress,
  useMyAddresses,
  useSetDefaultAddress,
  useUpdateAddress,
} from '../../../hooks/useAddresses';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { REGIONS } from '../../../lib/constants';
import { usePageSeo } from '../../../lib/seo';
import { formatPhone, getLocalized } from '../../../lib/utils';
import { addressSchema, type AddressFormValues } from '../../../lib/validation';
import type { Address, Locale } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { useUiStore } from '../../../store/uiStore';

type AddressFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: Address | null;
  defaultName: string;
  defaultPhone: string;
  lang: Locale;
  isSaving: boolean;
  onSave: (values: AddressFormValues) => Promise<void>;
};

const AddressFormDialog = memo(function AddressFormDialog({
  open,
  onOpenChange,
  editing,
  defaultName,
  defaultPhone,
  lang,
  isSaving,
  onSave,
}: AddressFormDialogProps) {
  const { t } = useTranslation();

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: {
      label: t('account.addresses.labelPresets.home'),
      recipientName: defaultName,
      phone: defaultPhone,
      region: 'yerevan',
      city: 'Երևան',
      address: '',
      isDefault: false,
    },
  });

  useEffect(() => {
    if (!open) return;
    if (editing) {
      reset({
        label: editing.label,
        recipientName: editing.recipientName,
        phone: editing.phone,
        region: editing.region,
        city: editing.city,
        address: editing.address,
        isDefault: editing.isDefault,
      });
    } else {
      reset({
        label: t('account.addresses.labelPresets.home'),
        recipientName: defaultName,
        phone: defaultPhone,
        region: 'yerevan',
        city: getLocalized(REGIONS[0].name, lang),
        address: '',
        isDefault: false,
      });
    }
  }, [open, editing, defaultName, defaultPhone, lang, reset, t]);

  const currentLabel = watch('label');

  const labelPresets = [
    t('account.addresses.labelPresets.home'),
    t('account.addresses.labelPresets.work'),
    t('account.addresses.labelPresets.other'),
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('account.addresses.edit') : t('account.addresses.add')}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSave)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="addr-label">{t('account.addresses.label')}</Label>
            <div className="flex flex-wrap gap-1.5 pb-1">
              {labelPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setValue('label', preset, { shouldValidate: true })
                  }
                  className={`rounded-md border px-2.5 py-1 text-caption font-medium transition-colors ${
                    currentLabel === preset
                      ? 'border-lumex-amber bg-lumex-amber-soft text-lumex-graphite'
                      : 'border-lumex-mist bg-white text-lumex-stone hover:bg-lumex-sand'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Input
              id="addr-label"
              aria-invalid={Boolean(errors.label)}
              aria-describedby={errors.label ? 'addr-label-error' : undefined}
              {...register('label')}
            />
            {errors.label?.message && (
              <p id="addr-label-error" className="text-caption text-lumex-error">
                {t(errors.label.message)}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="addr-recipient">
                {t('account.addresses.recipient')}
              </Label>
              <Input
                id="addr-recipient"
                aria-invalid={Boolean(errors.recipientName)}
                aria-describedby={
                  errors.recipientName ? 'addr-recipient-error' : undefined
                }
                {...register('recipientName')}
              />
              {errors.recipientName?.message && (
                <p
                  id="addr-recipient-error"
                  className="text-caption text-lumex-error"
                >
                  {t(errors.recipientName.message)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="addr-phone">{t('account.addresses.phone')}</Label>
              <Input
                id="addr-phone"
                inputMode="tel"
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={errors.phone ? 'addr-phone-error' : undefined}
                {...register('phone')}
              />
              {errors.phone?.message && (
                <p id="addr-phone-error" className="text-caption text-lumex-error">
                  {t(errors.phone.message)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="addr-region">{t('account.addresses.region')}</Label>
              <select
                id="addr-region"
                {...register('region')}
                className="flex h-10 w-full rounded-md border border-lumex-mist bg-white px-3 py-2 text-small text-lumex-graphite outline-none focus-visible:border-lumex-amber focus-visible:ring-3 focus-visible:ring-lumex-amber/30"
              >
                {REGIONS.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {getLocalized(reg.name, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="addr-city">{t('account.addresses.city')}</Label>
              <Input
                id="addr-city"
                aria-invalid={Boolean(errors.city)}
                aria-describedby={errors.city ? 'addr-city-error' : undefined}
                {...register('city')}
              />
              {errors.city?.message && (
                <p id="addr-city-error" className="text-caption text-lumex-error">
                  {t(errors.city.message)}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="addr-street">{t('account.addresses.address')}</Label>
            <Input
              id="addr-street"
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'addr-street-error' : undefined}
              {...register('address')}
            />
            {errors.address?.message && (
              <p id="addr-street-error" className="text-caption text-lumex-error">
                {t(errors.address.message)}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <Controller
              control={control}
              name="isDefault"
              render={({ field }) => (
                <Checkbox
                  id="addr-default"
                  checked={field.value}
                  onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                />
              )}
            />
            <Label
              htmlFor="addr-default"
              className="text-small font-normal text-lumex-graphite"
            >
              {t('account.addresses.isDefault')}
            </Label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              <span>{t('account.addresses.save')}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
});

export function AddressesPage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const lang = useUiStore((s) => s.lang) as Locale;
  const headingRef = useFocusHeading();

  const addressesQuery = useMyAddresses();
  const createMutation = useCreateAddress();
  const updateMutation = useUpdateAddress();
  const deleteMutation = useDeleteAddress();
  const setDefaultMutation = useSetDefaultAddress();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [deleting, setDeleting] = useState<Address | null>(null);

  usePageSeo({
    title: `${t('account.addresses.title')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  if (addressesQuery.isError) {
    return (
      <PageTransition>
        <ErrorState onRetry={() => void addressesQuery.refetch()} />
      </PageTransition>
    );
  }

  const addresses = addressesQuery.data ?? [];

  const handleOpenAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (addr: Address) => {
    setEditing(addr);
    setFormOpen(true);
  };

  const handleSave = async (values: AddressFormValues) => {
    try {
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload: values });
      } else {
        await createMutation.mutateAsync(values);
      }
      toast.success(t('account.addresses.saved'));
      setFormOpen(false);
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleting) return;
    try {
      await deleteMutation.mutateAsync(deleting.id);
      toast.success(t('account.addresses.deleted'));
      setDeleting(null);
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleSetDefault = async (id: string) => {
    try {
      await setDefaultMutation.mutateAsync(id);
      toast.success(t('account.addresses.saved'));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  return (
    <PageTransition className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-xl font-bold text-lumex-graphite outline-none"
        >
          {t('account.addresses.title')}
        </h1>
        <Button type="button" size="sm" onClick={handleOpenAdd}>
          <Plus className="size-4" />
          <span>{t('account.addresses.add')}</span>
        </Button>
      </div>

      {addressesQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-lg" />
          ))}
        </div>
      ) : addresses.length === 0 ? (
        <EmptyState
          title={t('account.addresses.empty')}
          description={t('account.addresses.emptyDesc')}
          action={
            <Button type="button" onClick={handleOpenAdd}>
              <Plus className="size-4" />
              <span>{t('account.addresses.add')}</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {addresses.map((addr) => {
            const regionObj = REGIONS.find((r) => r.id === addr.region);
            return (
              <div
                key={addr.id}
                className="flex flex-col justify-between rounded-lg border border-lumex-mist bg-white p-5 shadow-soft space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="size-4 text-lumex-graphite" />
                      <span className="font-heading text-base font-semibold text-lumex-graphite">
                        {addr.label}
                      </span>
                    </div>
                    {addr.isDefault && (
                      <Badge variant="status">
                        {t('account.addresses.default')}
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1 text-small text-lumex-stone">
                    <p className="font-medium text-lumex-graphite">
                      {addr.recipientName}
                    </p>
                    <p className="font-mono text-caption text-lumex-graphite">
                      {formatPhone(addr.phone)}
                    </p>
                    <p>
                      {regionObj
                        ? getLocalized(regionObj.name, lang)
                        : addr.region}
                      , {addr.city}
                    </p>
                    <p>{addr.address}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-lumex-mist pt-3">
                  {!addr.isDefault && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => void handleSetDefault(addr.id)}
                      disabled={setDefaultMutation.isPending}
                    >
                      <Star className="size-3" />
                      <span>{t('account.addresses.setDefault')}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => handleOpenEdit(addr)}
                  >
                    <Pencil className="size-3" />
                    <span>{t('account.addresses.edit')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    onClick={() => setDeleting(addr)}
                  >
                    <Trash2 className="size-3" />
                    <span>{t('account.addresses.delete')}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AddressFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        defaultName={user?.name ?? ''}
        defaultPhone={user?.phone ?? ''}
        lang={lang}
        isSaving={createMutation.isPending || updateMutation.isPending}
        onSave={handleSave}
      />

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('account.addresses.deleteConfirm')}</DialogTitle>
            <DialogDescription>
              {t('account.addresses.deleteConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleting(null)}
              disabled={deleteMutation.isPending}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDeleteConfirm()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              )}
              <span>{t('account.addresses.delete')}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageTransition>
  );
}
