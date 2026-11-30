import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function CategoriesPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView
      title={t('admin.categories')}
      routeLabel="/admin/categories"
    />
  );
}
