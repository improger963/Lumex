import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function BrandsPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView title={t('admin.brands')} routeLabel="/admin/brands" />
  );
}
