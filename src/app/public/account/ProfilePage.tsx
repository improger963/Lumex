import { memo, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader } from '../../../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog';
import { Input } from '../../../components/ui/input';
import { Skeleton } from '../../../components/ui/skeleton';
import { useUpdateProfile } from '../../../hooks/useAuth';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useMyOrders } from '../../../hooks/useOrders';
import { invalidateDomain } from '../../../lib/queryKeys';
import { usePageSeo } from '../../../lib/seo';
import { formatShortDate } from '../../../lib/utils';
import {
  deleteAccountSchema,
  profileSchema,
  type DeleteAccountFormValues,
  type ProfileFormValues,
} from '../../../lib/validation';
import { api } from '../../../services/apiClient';
import { ApiError, type Locale, type User } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { useUiStore } from '../../../store/uiStore';

type ProfileFormProps = {
  user: User;
};

const ProfileForm = memo(function ProfileForm({ user }: ProfileFormProps) {
  const { t } = useTranslation();
  const updateProfileMutation = useUpdateProfile();

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user.name,
      phone: user.phone,
    },
  });

  useEffect(() => {
    reset({
      name: user.name,
      phone: user.phone,
    });
  }, [user.name, user.phone, reset]);

  const onSubmit = async (values: ProfileFormValues) => {
    try {
      await updateProfileMutation.mutateAsync(values);
      toast.success(t('account.profile.saved'));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_TAKEN') {
        setError('phone', { message: 'auth.register.errors.phoneTaken' });
        return;
      }
      toast.error(t('common.errorDescription'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <FieldWrapper
          htmlFor="profile-name"
          label={t('account.profile.name')}
          error={errors.name?.message ? t(errors.name.message) : undefined}
        >
          <Input
            id="profile-name"
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            {...register('name')}
          />
        </FieldWrapper>

        <FieldWrapper
          htmlFor="profile-phone"
          label={t('account.profile.phone')}
          error={errors.phone?.message ? t(errors.phone.message) : undefined}
        >
          <Input
            id="profile-phone"
            inputMode="tel"
            autoComplete="tel"
            aria-invalid={Boolean(errors.phone)}
            {...register('phone')}
          />
        </FieldWrapper>
      </div>

      <FieldWrapper
        htmlFor="profile-email"
        label={t('account.profile.email')}
        hint={t('account.profile.emailReadonly')}
      >
        <div className="relative">
          <Lock
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
            strokeWidth={1.75}
          />
          <Input
            id="profile-email"
            type="email"
            value={user.email}
            readOnly
            disabled
            className="bg-surface-muted pl-10 text-ink-muted"
          />
        </div>
      </FieldWrapper>

      <div className="flex justify-end pt-2">
        <Button
          type="submit"
          loading={updateProfileMutation.isPending}
        >
          <span>{t('account.profile.save')}</span>
        </Button>
      </div>
    </form>
  );
});

export function ProfilePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const lang = useUiStore((s) => s.lang) as Locale;
  const ordersQuery = useMyOrders();
  const headingRef = useFocusHeading();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const deleteForm = useForm<DeleteAccountFormValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { password: '' },
  });

  usePageSeo({
    title: `${t('account.profile.title')} — LUMEX`,
    description: t('pages.homeSeoDesc'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  if (!user) return null;

  const orders = ordersQuery.data ?? [];
  const totalOrders = orders.length;
  const activeOrders = orders.filter(
    (o) =>
      o.status === 'new' ||
      o.status === 'confirmed' ||
      o.status === 'packed' ||
      o.status === 'shipped',
  ).length;
  const totalSpent = orders
    .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
    .reduce((sum, o) => sum + o.total, 0);
  const memberSince = formatShortDate(user.createdAt, lang);

  const handleDeleteAccount = async (values: DeleteAccountFormValues) => {
    try {
      await api.deleteMyAccount(values.password);
      invalidateDomain(queryClient, 'userChanged');
      queryClient.clear();
      setDeleteDialogOpen(false);
      toast.success(t('accountExtra.deleteAccountSuccess'));
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') {
        deleteForm.setError('password', {
          message: 'accountExtra.deleteAccountWrongPassword',
        });
        return;
      }
      if (err instanceof ApiError && err.code === 'LAST_ADMIN') {
        toast.error(t('accountExtra.deleteAccountLastAdmin'));
        return;
      }
      toast.error(t('common.errorDescription'));
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="space-y-2 p-4 pb-2 sm:p-6 sm:pb-2 md:p-8 md:pb-2">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-heading text-h3 font-bold tracking-tight text-ink outline-none sm:text-h2"
          >
            {t('account.profile.title')}
          </h1>
        </CardHeader>
        <CardContent className="p-4 pt-4 sm:p-6 sm:pt-4 md:p-8 md:pt-4">
          <ProfileForm user={user} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-5">
          <p className="text-overline uppercase text-ink-muted">
            {t('account.stats.totalOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-heading text-price-lg text-ink tabular-nums">
              {totalOrders}
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-5">
          <p className="text-overline uppercase text-ink-muted">
            {t('account.stats.activeOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-heading text-price-lg text-ink tabular-nums">
              {activeOrders}
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-5">
          <p className="text-overline uppercase text-ink-muted">
            {t('account.stats.totalSpent')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-24" />
          ) : (
            <p className="font-heading text-price-lg text-ink tabular-nums">
              <Money amount={totalSpent} />
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:p-5">
          <p className="text-overline uppercase text-ink-muted">
            {t('account.stats.memberSince')}
          </p>
          <p className="font-heading text-h4 text-ink tabular-nums">
            {memberSince}
          </p>
        </div>
      </div>

      {/* Danger zone: delete account */}
      <Card className="border-status-danger/30">
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 font-heading text-h4 font-bold text-status-danger">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <span>{t('accountExtra.deleteAccountTitle')}</span>
            </h2>
            <p className="text-small text-ink-muted">
              {t('accountExtra.deleteAccountDesc')}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              deleteForm.reset({ password: '' });
              setDeleteDialogOpen(true);
            }}
            className="w-full shrink-0 border-status-danger/40 text-status-danger hover:bg-status-danger/10 sm:w-auto"
          >
            {t('accountExtra.deleteAccountConfirm')}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-h4 text-ink">
              {t('accountExtra.deleteAccountTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('accountExtra.deleteAccountDesc')}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={deleteForm.handleSubmit(handleDeleteAccount)}
            className="space-y-4"
            noValidate
          >
            <FieldWrapper
              htmlFor="delete-account-password"
              label={t('auth.passwordLabel')}
              error={
                deleteForm.formState.errors.password?.message
                  ? t(deleteForm.formState.errors.password.message)
                  : undefined
              }
            >
              <Input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(deleteForm.formState.errors.password)}
                {...deleteForm.register('password')}
              />
            </FieldWrapper>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteDialogOpen(false)}
                disabled={deleteForm.formState.isSubmitting}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                loading={deleteForm.formState.isSubmitting}
              >
                {t('accountExtra.deleteAccountConfirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
