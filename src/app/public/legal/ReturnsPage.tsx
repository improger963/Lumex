import { useTranslation } from 'react-i18next';
import { LegalPageLayout } from '../../../components/legal/LegalPageLayout';
import { RichText } from '../../../components/common/RichText';
import { useCmsPageOverride } from '../../../hooks/useContent';
import { legalHy, legalRu } from '../../../lib/legalContent';
import { buildBreadcrumbJsonLd, usePageSeo } from '../../../lib/seo';
import type { Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

export function ReturnsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = `${origin}/legal/returns`;
  const content = lang === 'ru' ? legalRu.returns : legalHy.returns;
  const cms = useCmsPageOverride('returns');
  const title = cms?.title || content.title;

  usePageSeo({
    title: cms?.title ? `${cms.title} — LUMEX` : content.seoTitle,
    description: content.seoDescription,
    canonical,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: title, url: canonical },
    ]),
  });

  return (
    <LegalPageLayout
      title={title}
      sections={cms ? [] : content.sections}
      extraContent={
        cms ? (
          <RichText nodes={cms.nodes} lang={cms.lang} className="space-y-3" />
        ) : undefined
      }
    />
  );
}
