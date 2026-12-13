import { memo, useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'motion/react';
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
  DialogBody,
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
import {
  LUMEX_EASE,
  MOTION_DURATION,
  useLumexReducedMotion,
} from '../../../lib/motion';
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
    <Dialog open={open} onOpenChange={(next) => { if (!isSaving) onOpenChange(next); }}>
      <DialogContent fullScreenMobile width="lg" className="lumex-customer-surface">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('account.addresses.edit') : t('account.addresses.add')}
          </DialogTitle>
          <DialogDescription>{t('customerSpace.addressHint')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSave)} className="flex min-h-0 flex-1 flex-col" noValidate>
          <DialogBody className="pt-0">
          <FieldWrapper
            htmlFor="addr-label"
            label={t('account.addresses.label')}
            error={errors.label?.message ? t(errors.label.message) : undefined}
          >
            <div className="flex flex-wrap gap-2 pb-1">
              {labelPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={currentLabel === preset}
                  onClick={() =>
                    setValue('label', preset, { shouldValidate: true })
                  }
                  className={cn(
                    'min-h-11 rounded-control border px-3 py-2 text-small font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100',
                    currentLabel === preset
                      ? 'border-lime-300 bg-lime-50 font-semibold text-lime-700'
                      : 'border-border-subtle bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink',
                  )}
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
                autoComplete="name"
                aria-invalid={Boolean(errors.recipientName)}
                aria-describedby={errors.recipientName ? 'addr-recipient-error' : undefined}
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
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                aria-invalid={Boolean(errors.phone)}
                aria-describedby={errors.phone ? 'addr-phone-error' : undefined}
                {...register('phone')}
              />
            </FieldWrapper>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldWrapper
              htmlFor="addr-region"
              label={t('account.addresses.region')}
              error={errors.region?.message ? t(errors.region.message) : undefined}
            >
              <select
                id="addr-region"
                autoComplete="address-level1"
                aria-invalid={Boolean(errors.region)}
                aria-describedby={errors.region ? 'addr-region-error' : undefined}
                {...register('region')}
                className="flex h-11 w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-base text-ink outline-none transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:border-lime-700 focus-visible:ring-2 focus-visible:ring-lime-600/30 sm:h-10 sm:text-small"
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
                autoComplete="address-level2"
                aria-invalid={Boolean(errors.city)}
                aria-describedby={errors.city ? 'addr-city-error' : undefined}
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
              autoComplete="street-address"
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'addr-street-error' : undefined}
              {...register('address')}
            />
          </FieldWrapper>

          <div className="flex min-h-12 items-center gap-3 rounded-control bg-surface-muted px-3 py-2">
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
              className="min-h-11 flex-1 text-small font-normal text-ink"
            >
              {t('account.addresses.isDefault')}
            </Label>
          </div>

          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-12" loading={isSaving}>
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
  const prefersReduced = useLumexReducedMotion();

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
  const addButtonRef = useRef<HTMLButtonElement | null>(null);

  usePageSeo({
    title: t('account.addresses.title'),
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
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const active = document.activeElement;
          if (!active || active === document.body || !active.isConnected) {
            (addButtonRef.current ?? headingRef.current)?.focus({ preventScroll: true });
          }
        });
      }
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
          className="font-heading text-section font-bold text-ink outline-none"
        >
          {t('account.addresses.title')}
        </h1>
        <Button ref={addButtonRef} type="button" size="sm" onClick={handleOpenAdd}>
          <Plus className="size-4" aria-hidden="true" strokeWidth={1.75} />
          <span>{t('account.addresses.add')}</span>
        </Button>
      </div>

      {addressesQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Skeleton key={idx} className="h-44 w-full rounded-card" />
          ))}
        </div>
      ) : addresses.length === 0 ? (
        <EmptyState
          compact
          icon={<MapPin className="size-10" aria-hidden="true" strokeWidth={1.75} />}
          title={t('account.addresses.empty')}
          description={t('account.addresses.emptyDesc')}
          action={
            <Button type="button" onClick={handleOpenAdd}>
              <Plus className="size-4" aria-hidden="true" strokeWidth={1.75} />
              <span>{t('account.addresses.add')}</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <AnimatePresence initial={false}>
            {addresses.map((addr) => {
              const regionObj = regions.find((r) => r.id === addr.region);
              return (
                <motion.div
                  key={addr.id}
                  layout={!prefersReduced}
                  initial={prefersReduced ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    prefersReduced
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.97 }
                  }
                  transition={{
                    duration: prefersReduced ? 0 : MOTION_DURATION.standard,
                    ease: LUMEX_EASE,
                  }}
                  className={cn(
                    'flex min-w-0 flex-col justify-between gap-4 rounded-card border bg-surface p-4 shadow-1 transition-colors duration-(--motion-standard) motion-reduce:transition-none sm:p-5',
                    addr.isDefault ? 'border-lime-300' : 'border-border-subtle hover:border-border-strong',
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-lime-50"><MapPin className="size-5 text-lime-700" aria-hidden="true" strokeWidth={1.75} /></span>
                        <span className="break-words font-heading text-h4 text-ink">
                          {addr.label}
                        </span>
                      </div>
                      {addr.isDefault && (
                        <Badge variant="default">
                          {t('account.addresses.default')}
                        </Badge>
                      )}
                    </div>

                    <div className="space-y-2 break-words text-small text-ink-muted">
                      <p className="font-medium text-ink">
                        {addr.recipientName}
                      </p>
                      <p className="text-caption font-medium text-ink tabular-nums">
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

                  <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                    {!addr.isDefault && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleSetDefault(addr.id)}
                        disabled={setDefaultMutation.isPending}
                      >
                        <Star className="size-4" aria-hidden="true" strokeWidth={1.75} />
                        <span>{t('account.addresses.setDefault')}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenEdit(addr)}
                    >
                      <Pencil className="size-4" aria-hidden="true" strokeWidth={1.75} />
                      <span>{t('account.addresses.edit')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-status-danger no-underline hover:bg-status-danger/10 hover:text-status-danger"
                      onClick={() => setDeleting(addr)}
                    >
                      <Trash2 className="size-4" aria-hidden="true" strokeWidth={1.75} />
                      <span>{t('account.addresses.delete')}</span>
                    </Button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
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
        <DialogContent width="sm" className="lumex-customer-surface">
          <DialogHeader>
            <DialogTitle>{t('account.addresses.deleteConfirm')}</DialogTitle>
            <DialogDescription>
              {t('account.addresses.deleteConfirmDesc')}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="pt-0">
            {deleting && <p className="break-words rounded-control bg-surface-muted p-3 text-small text-ink"><strong>{deleting.label}</strong><br />{deleting.city}, {deleting.address}</p>}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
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
