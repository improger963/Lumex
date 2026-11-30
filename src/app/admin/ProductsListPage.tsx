import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function ProductsListPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView
      title={t('admin.products')}
      routeLabel="/admin/products"
    />
  );
}
