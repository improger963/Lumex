import { useTranslation } from 'react-i18next';
import { PlaceholderView } from '../../../components/common/PlaceholderView';

export function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <PlaceholderView
      title={t('pages.privacyTitle')}
      routeLabel="/legal/privacy"
    />
  );
}
