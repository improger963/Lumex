import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { PlaceholderView } from '../../components/common/PlaceholderView';
import { Button } from '../../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useLogout } from '../../hooks/useAuth';
import { useAuthStore } from '../../store/authStore';

export function AccountPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logoutMutation = useLogout();

  const handleSignOut = async () => {
    await logoutMutation.mutateAsync();
    toast.success(t('auth.logoutSuccess'));
    navigate('/');
  };

  return (
    <PlaceholderView title={t('pages.accountTitle')} routeLabel="/account">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        {user ? (
          <>
            <div className="text-sm">
              <p className="font-medium text-foreground">{user.name}</p>
              <p className="text-muted-foreground">{user.email}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleSignOut()}
              disabled={logoutMutation.isPending}
            >
              <LogOut className="size-4" />
              <span>{t('auth.logout')}</span>
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-3">
            <Button nativeButton={false} render={<Link to="/login" />}>
              {t('nav.login')}
            </Button>
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link to="/register" />}
            >
              {t('nav.register')}
            </Button>
          </div>
        )}
      </div>

      <Tabs defaultValue="profile" className="w-full">
        <TabsList>
          <TabsTrigger value="profile">{t('pages.accountProfile')}</TabsTrigger>
          <TabsTrigger value="orders">{t('pages.accountOrders')}</TabsTrigger>
          <TabsTrigger value="addresses">{t('pages.accountAddresses')}</TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="pt-4 text-sm text-muted-foreground">
          {t('pages.accountProfile')} — {t('common.comingSoonPhase')}
        </TabsContent>
        <TabsContent value="orders" className="pt-4 text-sm text-muted-foreground">
          {t('pages.accountOrders')} — {t('common.comingSoonPhase')}
        </TabsContent>
        <TabsContent value="addresses" className="pt-4 text-sm text-muted-foreground">
          {t('pages.accountAddresses')} — {t('common.comingSoonPhase')}
        </TabsContent>
      </Tabs>
    </PlaceholderView>
  );
}
