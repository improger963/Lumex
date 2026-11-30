import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../components/common/PlaceholderView';

export function ContactPage() {
  const { t } = useTranslation();
  return <PlaceholderView title={t('pages.contactTitle')} routeLabel="/contact" />;
}
