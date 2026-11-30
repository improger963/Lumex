import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function OrderDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  return (
    <PlaceholderView
      title={t('admin.orderDetail')}
      routeLabel={`/admin/orders/${id ?? ''}`}
    />
  );
}
