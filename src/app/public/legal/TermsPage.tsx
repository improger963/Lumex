import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../../components/common/PlaceholderView';

export function TermsPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView title={t('pages.termsTitle')} routeLabel="/legal/terms" />
  );
}
