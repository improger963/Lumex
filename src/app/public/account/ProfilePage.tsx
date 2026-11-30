import { memo, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Money } from '../../../components/common/Money';
import { PageTransition } from '../../../components/common/PageTransition';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { Skeleton } from '../../../components/ui/skeleton';
import { useUpdateProfile } from '../../../hooks/useAuth';
import { useFocusHeading } from '../../../hooks/useFocusHeading';
import { useMyOrders } from '../../../hooks/useOrders';
import { usePageSeo } from '../../../lib/seo';
import { formatShortDate } from '../../../lib/utils';
import { profileSchema, type ProfileFormValues } from '../../../lib/validation';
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
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="profile-name">{t('account.profile.name')}</Label>
          <Input
            id="profile-name"
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'profile-name-error' : undefined}
            {...register('name')}
          />
          {errors.name?.message && (
            <p id="profile-name-error" className="text-caption text-lumex-error">
              {t(errors.name.message)}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-phone">{t('account.profile.phone')}</Label>
          <Input
            id="profile-phone"
            inputMode="tel"
            autoComplete="tel"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? 'profile-phone-error' : undefined}
            {...register('phone')}
          />
          {errors.phone?.message && (
            <p id="profile-phone-error" className="text-caption text-lumex-error">
              {t(errors.phone.message)}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profile-email">{t('account.profile.email')}</Label>
        <Input
          id="profile-email"
          type="email"
          value={user.email}
          readOnly
          disabled
          className="bg-lumex-sand/60 text-lumex-stone"
        />
        <p className="text-caption text-lumex-stone">
          {t('account.profile.emailReadonly')}
        </p>
      </div>

      <div className="flex justify-end pt-2">
        <Button type="submit" disabled={updateProfileMutation.isPending}>
          {updateProfileMutation.isPending && (
            <Loader2 className="mr-1.5 size-4 animate-spin" />
          )}
          <span>{t('account.profile.save')}</span>
        </Button>
      </div>
    </form>
  );
});

export function ProfilePage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const lang = useUiStore((s) => s.lang) as Locale;
  const ordersQuery = useMyOrders();
  const headingRef = useFocusHeading();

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
      o.status === 'new' || o.status === 'confirmed' || o.status === 'shipped',
  ).length;
  const totalSpent = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.total, 0);
  const memberSince = formatShortDate(user.createdAt, lang);

  return (
    <PageTransition className="space-y-6">
      <Card className="border-lumex-mist bg-white shadow-soft">
        <CardHeader>
          <CardTitle>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-xl font-bold text-lumex-graphite outline-none"
            >
              {t('account.profile.title')}
            </h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ProfileForm user={user} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-lg border border-lumex-mist bg-white p-4 shadow-soft space-y-1">
          <p className="text-caption text-lumex-stone">
            {t('account.stats.totalOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-mono text-xl font-bold text-lumex-graphite tabular-nums">
              {totalOrders}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-lumex-mist bg-white p-4 shadow-soft space-y-1">
          <p className="text-caption text-lumex-stone">
            {t('account.stats.activeOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-mono text-xl font-bold text-lumex-graphite tabular-nums">
              {activeOrders}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-lumex-mist bg-white p-4 shadow-soft space-y-1">
          <p className="text-caption text-lumex-stone">
            {t('account.stats.totalSpent')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-24" />
          ) : (
            <p className="font-mono text-xl font-bold text-lumex-graphite tabular-nums">
              <Money amount={totalSpent} />
            </p>
          )}
        </div>

        <div className="rounded-lg border border-lumex-mist bg-white p-4 shadow-soft space-y-1">
          <p className="text-caption text-lumex-stone">
            {t('account.stats.memberSince')}
          </p>
          <p className="font-mono text-base font-semibold text-lumex-graphite tabular-nums">
            {memberSince}
          </p>
        </div>
      </div>
    </PageTransition>
  );
}
