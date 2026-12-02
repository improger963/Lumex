import { memo, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { LineAccent } from '../../../components/common/LineAccent';
import { Money } from '../../../components/common/Money';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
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
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-lumex-stone"
            aria-hidden="true"
          />
          <Input
            id="profile-email"
            type="email"
            value={user.email}
            readOnly
            disabled
            className="bg-lumex-sand/70 pl-10 text-lumex-stone"
          />
        </div>
      </FieldWrapper>

      <div className="flex justify-end pt-2">
        <Button
          type="submit"
          variant="obsidian"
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
    <div className="space-y-6">
      <Card className="rounded-xl border-lumex-mist/85 bg-white">
        <CardHeader className="space-y-2.5 p-6 pb-2 md:p-8 md:pb-2">
          <CardTitle>
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-serif text-2xl font-semibold text-lumex-graphite outline-none sm:text-3xl"
            >
              {t('account.profile.title')}
            </h1>
          </CardTitle>
          <LineAccent animate={false} />
        </CardHeader>
        <CardContent className="p-6 pt-4 md:p-8 md:pt-4">
          <ProfileForm user={user} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="space-y-1.5 rounded-xl border border-lumex-mist/85 bg-white p-5 lumex-specular">
          <p className="text-eyebrow uppercase text-lumex-stone">
            {t('account.stats.totalOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-heading text-h3 font-bold text-lumex-graphite tabular-nums">
              {totalOrders}
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-xl border border-lumex-mist/85 bg-white p-5 lumex-specular">
          <p className="text-eyebrow uppercase text-lumex-stone">
            {t('account.stats.activeOrders')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-14" />
          ) : (
            <p className="font-heading text-h3 font-bold text-lumex-graphite tabular-nums">
              {activeOrders}
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-xl border border-lumex-mist/85 bg-white p-5 lumex-specular">
          <p className="text-eyebrow uppercase text-lumex-stone">
            {t('account.stats.totalSpent')}
          </p>
          {ordersQuery.isLoading ? (
            <Skeleton className="h-7 w-24" />
          ) : (
            <p className="font-heading text-h3 font-bold text-lumex-graphite tabular-nums">
              <Money amount={totalSpent} />
            </p>
          )}
        </div>

        <div className="space-y-1.5 rounded-xl border border-lumex-mist/85 bg-white p-5 lumex-specular">
          <p className="text-eyebrow uppercase text-lumex-stone">
            {t('account.stats.memberSince')}
          </p>
          <p className="font-mono text-base font-semibold text-lumex-graphite tabular-nums">
            {memberSince}
          </p>
        </div>
      </div>
    </div>
  );
}
