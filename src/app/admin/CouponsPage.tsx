import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function CouponsPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView title={t('admin.coupons')} routeLabel="/admin/coupons" />
  );
}
