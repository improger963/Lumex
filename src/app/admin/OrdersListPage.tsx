import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function OrdersListPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView title={t('admin.orders')} routeLabel="/admin/orders" />
  );
}
