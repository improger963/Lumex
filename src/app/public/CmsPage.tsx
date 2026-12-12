import { useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { PageLoader } from '../../components/common/PageLoader';
import { PageTransition } from '../../components/common/PageTransition';
import { RichText } from '../../components/common/RichText';
import {
  useCmsPageOverride,
  useContentTranslator,
  useMediaMap,
  usePage,
  useSiteBrand,
} from '../../hooks/useContent';
import { richTextToPlainText } from '../../lib/richText';
import {
  buildBreadcrumbJsonLd,
  buildWebPageJsonLd,
  DEFAULT_BRAND_NAME,
  resolveCanonicalUrl,
  usePageSeo,
} from '../../lib/seo';
import { buildCanonicalUrl } from '../../lib/seoConfig';
import type { Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function CmsPage() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const location = useLocation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const { page, isLoading } = usePage(slug);
  const cms = useCmsPageOverride(slug);
  const mediaMap = useMediaMap();
  const tr = useContentTranslator();
  const { brandName, formatTitle } = useSiteBrand();

  // CMS pages are reachable as /page/:slug and as /legal/:slug; the canonical
  // must describe the URL that actually rendered.
  const canonicalPath = location.pathname;
  const canonical = cms ? resolveCanonicalUrl(canonicalPath, lang) : null;
  const homeUrl = buildCanonicalUrl('/', '', lang);

  const resolvedTitle = useMemo(() => {
    if (!cms) return '';
    const seoTitle = tr(cms.page.seo?.title, '');
    return seoTitle || formatTitle(cms.title);
  }, [cms, formatTitle, tr]);

  const resolvedDescription = useMemo(() => {
    if (!cms) return '';
    const seoDesc = tr(cms.page.seo?.description, '');
    if (seoDesc) return seoDesc;
    const bodyExcerpt = richTextToPlainText(cms.nodes).slice(0, 155);
    return bodyExcerpt || t('pages.homeSeoDesc');
  }, [cms, t, tr]);

  const jsonLd = useMemo(() => {
    if (!cms || !canonical) return undefined;
    return [
      buildBreadcrumbJsonLd([
        { name: t('common.breadcrumbHome'), url: homeUrl },
        { name: cms.title, url: canonical },
      ]),
      buildWebPageJsonLd({
        name: resolvedTitle || cms.title,
        description: resolvedDescription || undefined,
        url: canonical,
        siteUrl: homeUrl,
        siteName: brandName,
        inLanguage: lang,
      }),
    ];
  }, [
    cms,
    canonical,
    homeUrl,
    resolvedTitle,
    resolvedDescription,
    brandName,
    lang,
    t,
  ]);

  usePageSeo({
    title: resolvedTitle || DEFAULT_BRAND_NAME,
    description: resolvedDescription || undefined,
    canonical,
    siteName: brandName,
    robots: !isLoading && !cms ? 'noindex,nofollow' : 'index,follow',
    jsonLd,
  });

  if (isLoading && !page) {
    return <PageLoader />;
  }

  if (!cms) {
    return <NotFoundPage />;
  }

  return (
    <PageTransition className="mx-auto max-w-3xl space-y-6">
      <Breadcrumbs
        items={[
          { label: t('common.breadcrumbHome'), to: '/' },
          { label: cms.title },
        ]}
      />

      <header className="space-y-3 border-b border-border-subtle pb-5">
        <p className="text-overline uppercase text-emerald-800">{brandName}</p>
        <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
          {cms.title}
        </h1>
      </header>

      <article className="space-y-4">
        <RichText
          nodes={cms.nodes}
          lang={cms.lang}
          resolveMedia={(id) => mediaMap[id] ?? null}
          className="space-y-3"
        />
      </article>
    </PageTransition>
  );
}
