import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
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
import { buildBreadcrumbJsonLd, DEFAULT_BRAND_NAME, usePageSeo } from '../../lib/seo';
import { NotFoundPage } from './NotFoundPage';

export function CmsPage() {
  const { slug = '' } = useParams();
  const { t } = useTranslation();
  const { page, isLoading } = usePage(slug);
  const cms = useCmsPageOverride(slug);
  const mediaMap = useMediaMap();
  const tr = useContentTranslator();
  const { brandName, formatTitle } = useSiteBrand();

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = slug ? `${origin}/page/${slug}` : `${origin}/`;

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

  usePageSeo({
    title: resolvedTitle || DEFAULT_BRAND_NAME,
    description: resolvedDescription || undefined,
    canonical: cms ? canonical : null,
    siteName: brandName,
    robots: !isLoading && !cms ? 'noindex,nofollow' : 'index,follow',
    jsonLd: cms
      ? buildBreadcrumbJsonLd([
          { name: t('common.breadcrumbHome'), url: `${origin}/` },
          { name: cms.title, url: canonical },
        ])
      : undefined,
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
