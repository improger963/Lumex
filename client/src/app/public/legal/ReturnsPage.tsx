import { useTranslation } from 'react-i18next';
import { LegalPageLayout } from '../../../components/legal/LegalPageLayout';
import { RichText } from '../../../components/common/RichText';
import {
  useCmsPageOverride,
  useContentTranslator,
  useMediaMap,
  useSiteBrand,
} from '../../../hooks/useContent';
import { legalHy, legalRu } from '../../../lib/legalContent';
import { extractRichTextHeadings } from '../../../lib/richText';
import { buildBreadcrumbJsonLd, resolveCanonicalUrl, usePageSeo } from '../../../lib/seo';
import { buildCanonicalUrl } from '../../../lib/seoConfig';
import type { Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

export function ReturnsPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { brandName, formatTitle } = useSiteBrand();
  const tr = useContentTranslator();
  const mediaMap = useMediaMap();

  const canonical = resolveCanonicalUrl('/legal/returns', lang);
  const homeUrl = buildCanonicalUrl('/', '', lang);
  const content = lang === 'ru' ? legalRu.returns : legalHy.returns;
  const cmsRecord = useCmsPageOverride('returns');
  // A published record with no body is an empty authoring slot, not an
  // override: the bundled copy must keep rendering until the CMS page is
  // actually written.
  const cms = cmsRecord?.hasBody ? cmsRecord : null;
  const title = cmsRecord?.title || content.title;
  const cmsToc = cms ? extractRichTextHeadings(cms.nodes) : undefined;

  usePageSeo({
    title: cmsRecord
      ? tr(cmsRecord.page.seo?.title, '') || formatTitle(cmsRecord.title)
      : formatTitle(content.title),
    description: tr(cmsRecord?.page.seo?.description, content.seoDescription),
    canonical,
    siteName: brandName,
    jsonLd: buildBreadcrumbJsonLd([
      { name: t('common.breadcrumbHome'), url: homeUrl },
      { name: title, url: canonical ?? homeUrl },
    ]),
  });

  return (
    <LegalPageLayout
      title={title}
      sections={cms ? [] : content.sections}
      tocSections={cms ? cmsToc : undefined}
      extraContent={
        cms ? (
          <RichText
            nodes={cms.nodes}
            lang={cms.lang}
            resolveMedia={(id) => mediaMap[id] ?? null}
            className="space-y-3"
          />
        ) : undefined
      }
    />
  );
}
