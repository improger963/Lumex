import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../../components/common/PlaceholderView';

export function ReturnsPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView
      title={t('pages.returnsTitle')}
      routeLabel="/legal/returns"
    />
  );
}
