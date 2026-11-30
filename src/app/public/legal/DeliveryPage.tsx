import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../../components/common/PlaceholderView';

export function DeliveryPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView
      title={t('pages.deliveryTitle')}
      routeLabel="/legal/delivery"
    />
  );
}
