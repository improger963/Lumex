import { useTranslation } from 'react-i18next';
import { LegalPageLayout } from '../../../components/legal/LegalPageLayout';
import { legalHy, legalRu } from '../../../lib/legalContent';
import { buildBreadcrumbJsonLd, usePageSeo } from '../../../lib/seo';
import type { Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

export function PrivacyPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/legal/privacy`;
  const content = lang === 'ru' ? legalRu.privacy : legalHy.privacy;

  usePageSeo({
    title: content.seoTitle,
    description: content.seoDescription,
    canonical,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: content.title, url: canonical },
    ]),
  });

  return <LegalPageLayout title={content.title} sections={content.sections} />;
}
