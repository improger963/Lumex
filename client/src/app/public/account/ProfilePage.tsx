import { memo, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowRight, Bell, Check, Heart, Lock, MapPin, Package, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { EmptyState } from '../../../components/common/EmptyState';
import { ErrorState } from '../../../components/common/ErrorState';
import { StateFeedbackSwap } from '../../../components/common/MotionPrimitives';
import { PasswordInput } from '../../../components/auth/PasswordInput';
import { StatusBadge } from '../../../components/admin/StatusBadge';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader } from '../../../components/ui/card';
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
import { Skeleton } from '../../../components/ui/skeleton';
import { useUpdateProfile } from '../../../hooks/useAuth';
import { useMyAddresses } from '../../../hooks/useAddresses';
import { useInAppNotifications } from '../../../hooks/useCommunication';
import { useWishlist } from '../../../hooks/useCommerce';
import { useWishlistStore } from '../../../store/wishlistStore';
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
import { isBackendAuthMode } from '../../../services/http/client';
import { ApiError, type Locale, type User } from '../../../services/types';
import { useAuthStore } from '../../../store/authStore';
import { useUiStore } from '../../../store/uiStore';

type ProfileFormProps = {
  user: User;
};

const ProfileForm = memo(function ProfileForm({ user }: ProfileFormProps) {
  const { t } = useTranslation();
  const updateProfileMutation = useUpdateProfile();
  const [savedJustNow, setSavedJustNow] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    },
    [],
  );

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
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
      setSavedJustNow(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSavedJustNow(false), 2000);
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
            aria-describedby={errors.name ? 'profile-name-error' : undefined}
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
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? 'profile-phone-error' : undefined}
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
            aria-describedby="profile-email-hint"
            className="bg-surface-muted pl-10 text-ink-muted"
          />
        </div>
      </FieldWrapper>

      <div className="flex flex-wrap justify-end gap-3 border-t border-border-subtle pt-5">
        <Button type="button" variant="secondary" disabled={!isDirty || updateProfileMutation.isPending} onClick={() => reset({ name: user.name, phone: user.phone })}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          className="min-h-12"
          disabled={!isDirty}
          loading={updateProfileMutation.isPending}
        >
          <StateFeedbackSwap
            state={
              updateProfileMutation.isPending
                ? 'pending'
                : savedJustNow
                  ? 'success'
                  : 'idle'
            }
          >
            {savedJustNow && <Check className="size-4" aria-hidden="true" />}
            <span>
              {savedJustNow ? t('account.profile.saved') : t('account.profile.save')}
            </span>
          </StateFeedbackSwap>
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
  // Account deletion is not part of the backend contract yet; hide the danger
  // zone in backend mode rather than deleting a local mock identity.
  const backendAuth = isBackendAuthMode();
  const ordersQuery = useMyOrders();
  const addressesQuery = useMyAddresses();
  const notificationsQuery = useInAppNotifications();
  const { items: savedItems } = useWishlist();
  const wishlistReady = useWishlistStore((s) => s.hydrated && s.ownerKey === `user:${user?.id}`);
  const headingRef = useFocusHeading();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const deleteForm = useForm<DeleteAccountFormValues>({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { password: '' },
  });

  usePageSeo({
    title: t('account.profile.title'),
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
  const recentOrders = [...orders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3);
  const overviewItems = [
    { to: '/account/orders', label: t('account.stats.activeOrders'), icon: Package, value: activeOrders, ready: ordersQuery.isSuccess },
    { to: '/wishlist', label: t('wishlist.title'), icon: Heart, value: savedItems.length, ready: wishlistReady },
    { to: '/account/addresses', label: t('account.sidebar.addresses'), icon: MapPin, value: addressesQuery.data?.length ?? 0, ready: addressesQuery.isSuccess },
    { to: '/account/notifications', label: t('customerSpace.unread'), icon: Bell, value: notificationsQuery.data?.filter((item) => !item.read).length ?? 0, ready: notificationsQuery.isSuccess },
  ];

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
      <div className="space-y-2">
        <h1 ref={headingRef} tabIndex={-1} className="font-heading text-section font-bold text-ink outline-none">{t('customerSpace.overview')}</h1>
        <p className="text-small text-ink-muted">{t('customerSpace.overviewHint')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {overviewItems.map(({ to, label, icon: Icon, value, ready }) => (
          <Link key={to} to={to} className="group min-w-0 space-y-3 border-b border-border-default p-4 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-hover) hover:-translate-y-0.5 hover:border-lime-600 hover:bg-surface-muted motion-reduce:transition-none motion-reduce:hover:translate-y-0">
            <div className="flex items-center justify-between gap-2">
              <Icon className="size-5 text-lime-700 transition-transform duration-(--motion-micro) group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100" aria-hidden="true" strokeWidth={1.75} />
              <ArrowRight className="size-4 text-ink-muted transition-transform duration-(--motion-micro) group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" aria-hidden="true" />
            </div>
            <p className="font-heading text-metric font-bold tabular-nums text-ink">{ready ? value : <span className="text-caption font-normal text-ink-muted">{t('customerSpace.dataUnavailable')}</span>}</p>
            <p className="break-words text-small font-medium text-ink-muted">{label}</p>
          </Link>
        ))}
      </div>
      <section aria-labelledby="recent-orders-title" className="overflow-hidden rounded-card border border-border-default bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-3 sm:px-6">
          <h2 id="recent-orders-title" className="font-heading text-h4 font-bold text-ink">{t('customerSpace.recentOrders')}</h2>
          <Link to="/account/orders" className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-lime-700 hover:underline">{t('account.orders.title')}<ArrowRight className="size-4" aria-hidden="true" /></Link>
        </div>
        {ordersQuery.isLoading ? <div className="space-y-3 p-5"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div> : ordersQuery.isError ? <ErrorState onRetry={() => void ordersQuery.refetch()} /> : recentOrders.length === 0 ? (
          <EmptyState compact icon={<Package className="size-10" aria-hidden="true" strokeWidth={1.75} />} title={t('account.orders.empty')} description={t('account.orders.emptyDesc')} action={<Button nativeButton={false} render={<Link to="/catalog" />}>{t('account.orders.emptyCta')}</Button>} />
        ) : (
          <div className="divide-y divide-border-subtle">
            {recentOrders.map((order) => (
              <Link key={order.id} to={`/account/orders/${order.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 transition-colors duration-(--motion-button) hover:bg-surface-muted motion-reduce:transition-none sm:px-6">
                <div className="min-w-0 space-y-1"><p className="break-all font-mono text-small font-semibold text-ink">{order.id}</p><time dateTime={order.createdAt} className="text-caption text-ink-muted">{formatShortDate(order.createdAt, lang)}</time></div>
                <div className="flex flex-wrap items-center gap-3"><StatusBadge status={order.status} dot /><Money amount={order.total} /><ArrowRight className="size-4 text-lime-700" aria-hidden="true" /></div>
              </Link>
            ))}
          </div>
        )}
      </section>
      <Card>
        <CardHeader className="space-y-2 border-b border-border-subtle p-4 sm:p-6">
          <h2 className="flex items-center gap-3 font-heading text-h4 font-bold text-ink">
            <UserRound className="size-5 text-lime-700" aria-hidden="true" strokeWidth={1.75} />
            {t('account.profile.title')}
          </h2>
        </CardHeader>
        <CardContent className="p-4 pt-4 sm:p-6 sm:pt-4 md:p-8 md:pt-4">
          <ProfileForm user={user} />
        </CardContent>
      </Card>

      <dl className="grid gap-4 rounded-card bg-surface-muted p-4 text-small sm:grid-cols-3 sm:p-5">
        <div className="space-y-1"><dt className="text-ink-muted">{t('account.stats.totalOrders')}</dt><dd className="font-semibold tabular-nums text-ink">{ordersQuery.isSuccess ? totalOrders : t('customerSpace.dataUnavailable')}</dd></div>
        <div className="space-y-1"><dt className="text-ink-muted">{t('account.stats.totalSpent')}</dt><dd className="font-semibold text-ink">{ordersQuery.isSuccess ? <Money amount={totalSpent} /> : t('customerSpace.dataUnavailable')}</dd></div>
        <div className="space-y-1"><dt className="text-ink-muted">{t('account.stats.memberSince')}</dt><dd className="font-semibold text-ink">{memberSince}</dd></div>
      </dl>

      {/* Danger zone: delete account (demo store only) */}
      {!backendAuth && (
        <>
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
            <DialogContent width="md" className="lumex-customer-surface">
              <DialogHeader>
                <DialogTitle>
                  {t('accountExtra.deleteAccountTitle')}
                </DialogTitle>
                <DialogDescription>
                  {t('accountExtra.deleteAccountDesc')}
                </DialogDescription>
              </DialogHeader>

              <form
                onSubmit={deleteForm.handleSubmit(handleDeleteAccount)}
                className="flex min-h-0 flex-1 flex-col"
                noValidate
              >
                <DialogBody className="pt-0">
                <FieldWrapper
                  htmlFor="delete-account-password"
                  label={t('auth.passwordLabel')}
                  error={
                    deleteForm.formState.errors.password?.message
                      ? t(deleteForm.formState.errors.password.message)
                      : undefined
                  }
                >
                  <PasswordInput
                    id="delete-account-password"
                    autoComplete="current-password"
                    aria-invalid={Boolean(deleteForm.formState.errors.password)}
                    aria-describedby={deleteForm.formState.errors.password ? 'delete-account-password-error' : undefined}
                    {...deleteForm.register('password')}
                  />
                </FieldWrapper>

                </DialogBody>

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
        </>
      )}
    </div>
  );
}
