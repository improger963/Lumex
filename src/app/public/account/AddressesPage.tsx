import { memo, useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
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
import { useStoreSettings } from '../../../hooks/useStoreSettings';
import { REGIONS } from '../../../lib/constants';
import { usePageSeo } from '../../../lib/seo';
import { cn, formatPhone, getLocalized } from '../../../lib/utils';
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
  regions: typeof REGIONS;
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
  regions,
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
      region: regions[0]?.id ?? 'yerevan',
      city: '',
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
        region: regions[0]?.id ?? 'yerevan',
        city: regions[0] ? getLocalized(regions[0].name, lang) : '',
        address: '',
        isDefault: false,
      });
    }
  }, [open, editing, defaultName, defaultPhone, lang, regions, reset, t]);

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
          <FieldWrapper
            htmlFor="addr-label"
            label={t('account.addresses.label')}
            error={errors.label?.message ? t(errors.label.message) : undefined}
          >
            <div className="flex flex-wrap gap-1.5 pb-1">
              {labelPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setValue('label', preset, { shouldValidate: true })
                  }
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-caption font-medium transition-colors',
                    currentLabel === preset
                      ? 'border-lumex-mint bg-lumex-mint-soft font-semibold text-lumex-graphite'
                      : 'border-lumex-mist bg-white text-lumex-stone hover:bg-lumex-sand hover:text-lumex-graphite',
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
            <Input
              id="addr-label"
              aria-invalid={Boolean(errors.label)}
              {...register('label')}
            />
          </FieldWrapper>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldWrapper
              htmlFor="addr-recipient"
              label={t('account.addresses.recipient')}
              error={
                errors.recipientName?.message
                  ? t(errors.recipientName.message)
                  : undefined
              }
            >
              <Input
                id="addr-recipient"
                aria-invalid={Boolean(errors.recipientName)}
                {...register('recipientName')}
              />
            </FieldWrapper>

            <FieldWrapper
              htmlFor="addr-phone"
              label={t('account.addresses.phone')}
              error={errors.phone?.message ? t(errors.phone.message) : undefined}
            >
              <Input
                id="addr-phone"
                inputMode="tel"
                aria-invalid={Boolean(errors.phone)}
                {...register('phone')}
              />
            </FieldWrapper>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldWrapper
              htmlFor="addr-region"
              label={t('account.addresses.region')}
            >
              <select
                id="addr-region"
                {...register('region')}
                className="flex h-11 w-full rounded-md border border-lumex-mist bg-white px-3.5 py-2 text-small text-lumex-graphite outline-none transition-colors focus-visible:border-lumex-mint focus-visible:ring-2 focus-visible:ring-lumex-mint/30"
              >
                {regions.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {getLocalized(reg.name, lang)}
                  </option>
                ))}
              </select>
            </FieldWrapper>

            <FieldWrapper
              htmlFor="addr-city"
              label={t('account.addresses.city')}
              error={errors.city?.message ? t(errors.city.message) : undefined}
            >
              <Input
                id="addr-city"
                aria-invalid={Boolean(errors.city)}
                {...register('city')}
              />
            </FieldWrapper>
          </div>

          <FieldWrapper
            htmlFor="addr-street"
            label={t('account.addresses.address')}
            error={errors.address?.message ? t(errors.address.message) : undefined}
          >
            <Input
              id="addr-street"
              aria-invalid={Boolean(errors.address)}
              {...register('address')}
            />
          </FieldWrapper>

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
            <Button type="submit" loading={isSaving}>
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
  const { data: settings } = useStoreSettings();
  const regions =
    settings?.regions && settings.regions.length > 0 ? settings.regions : REGIONS;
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
    return <ErrorState onRetry={() => void addressesQuery.refetch()} />;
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="font-heading text-h2 font-bold text-lumex-graphite outline-none"
        >
          {t('account.addresses.title')}
        </h1>
        <Button type="button" size="sm" onClick={handleOpenAdd}>
          <Plus className="size-4" aria-hidden="true" />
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
              <Plus className="size-4" aria-hidden="true" />
              <span>{t('account.addresses.add')}</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {addresses.map((addr) => {
            const regionObj = regions.find((r) => r.id === addr.region);
            return (
              <div
                key={addr.id}
                className="flex flex-col justify-between space-y-4 rounded-lg border border-lumex-mist bg-white p-5 shadow-card"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="size-4 text-lumex-mint-deep" aria-hidden="true" />
                      <span className="font-heading text-h3 font-semibold text-lumex-graphite">
                        {addr.label}
                      </span>
                    </div>
                    {addr.isDefault && (
                      <Badge variant="default">
                        {t('account.addresses.default')}
                      </Badge>
                    )}
                  </div>

                  <div className="space-y-1 text-small text-lumex-stone">
                    <p className="font-medium text-lumex-graphite">
                      {addr.recipientName}
                    </p>
                    <p className="font-mono text-caption text-lumex-graphite tabular-nums">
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
                      <Star className="size-3" aria-hidden="true" />
                      <span>{t('account.addresses.setDefault')}</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => handleOpenEdit(addr)}
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    <span>{t('account.addresses.edit')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="text-lumex-error hover:bg-lumex-error/10 hover:text-lumex-error"
                    onClick={() => setDeleting(addr)}
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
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
        regions={regions}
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
              loading={deleteMutation.isPending}
            >
              <span>{t('account.addresses.delete')}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
