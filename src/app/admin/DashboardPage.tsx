import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function DashboardPage() {
  const { t } = useTranslation();
  return <PlaceholderView title={t('admin.dashboard')} routeLabel="/admin" />;
}
