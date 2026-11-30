import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';
import { useAuthStore } from '../../store/authStore';

export function UsersPage() {
  const { t } = useTranslation();
  const role = useAuthStore((s) => s.role);

  if (role !== 'admin') {
    return <Navigate to="/admin" replace />;
  }

  return (
    <PlaceholderView title={t('admin.users')} routeLabel="/admin/users" />
  );
}
