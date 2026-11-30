import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function ProductFormPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  return (
    <PlaceholderView
      title={t('admin.productForm')}
      routeLabel={id ? `/admin/products/${id}/edit` : '/admin/products/new'}
    />
  );
}
