import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  GitCompareArrows,
  Minus,
  Plus,
  ShoppingCart,
  Truck,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EditorialHeader } from '../../components/common/EditorialHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { Money } from '../../components/common/Money';
import { Spark } from '../../components/common/Spark';
import { StockBadge } from '../../components/common/StockBadge';
import { ProductGallery } from '../../components/product/ProductGallery';
import { ProductGrid } from '../../components/product/ProductGrid';
import { QuickOrderModal } from '../../components/product/QuickOrderModal';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { useProduct, useRelatedProducts } from '../../hooks/useProduct';
import { resolveProductPricing } from '../../lib/pricing';
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  usePageSeo,
} from '../../lib/seo';
import { cn, formatShortDate, getLocalized } from '../../lib/utils';
import { ApiError, type Brand, type Locale } from '../../services/types';
import { useCartStore } from '../../store/cartStore';
import { useUiStore } from '../../store/uiStore';
import { NotFoundPage } from './NotFoundPage';

export function ProductPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const lang = useUiStore((s) => s.lang) as Locale;
  const addToCart = useCartStore((s) => s.add);

  const [qty, setQty] = useState(1);
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);

  useEffect(() => {
    setQty(1);
  }, [slug]);

  const productQuery = useProduct(slug);
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();

  const product = productQuery.data;
  const relatedQuery = useRelatedProducts(product?.id ?? '', 4);

  useEffect(() => {
    if (product) {
      setQty((prev) => Math.min(prev, Math.max(1, product.stock)));
    }
  }, [product?.stock]);

  const categories = categoriesQuery.data ?? [];
  const brands = brandsQuery.data ?? [];

  const category = product
    ? categories.find((c) => c.id === product.categoryId)
    : undefined;
  const brand = product
    ? brands.find((b) => b.id === product.brandId)
    : undefined;

  const brandsById = useMemo(() => {
    const map: Record<string, Brand> = {};
    for (const b of brands) map[b.id] = b;
    return map;
  }, [brands]);

  const productName = product ? getLocalized(product.name, lang) : '';
  const productDescription = product
    ? getLocalized(product.description, lang)
    : '';

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://lumex.am';
  const canonical = product ? `${origin}/product/${product.slug}` : null;

  const jsonLd = useMemo(() => {
    if (!product || !canonical) return undefined;
    const breadcrumbItems = [
      { name: t('common.breadcrumbHome'), url: `${origin}/` },
      { name: t('nav.catalog'), url: `${origin}/catalog` },
      ...(category
        ? [
            {
              name: getLocalized(category.name, lang),
              url: `${origin}/category/${category.slug}`,
            },
          ]
        : []),
      { name: productName, url: canonical },
    ];
    return [
      buildProductJsonLd({
        name: productName,
        description: productDescription,
        images: product.images,
        sku: product.sku,
        brandName: brand?.name,
        price: product.price,
        priceCurrency: 'AMD',
        inStock: product.stock > 0,
        url: canonical,
      }),
      buildBreadcrumbJsonLd(breadcrumbItems),
    ];
  }, [
    product,
    canonical,
    productName,
    productDescription,
    brand,
    category,
    lang,
    origin,
    t,
  ]);

  usePageSeo({
    title: productName
      ? `${productName} — LUMEX`
      : `${t('pages.productTitle')} — LUMEX`,
    description: productDescription || t('catalog.seoDescription'),
    canonical,
    ogType: product ? 'product' : 'website',
    ogImage: product?.images[0],
    productPriceAmount: product?.price,
    productPriceCurrency: 'AMD',
    robots:
      productQuery.isError &&
      productQuery.error instanceof ApiError &&
      productQuery.error.status === 404
        ? 'noindex,nofollow'
        : 'index,follow',
    jsonLd,
  });

  if (productQuery.isError) {
    if (
      productQuery.error instanceof ApiError &&
      productQuery.error.status === 404
    ) {
      return <NotFoundPage />;
    }
    return <ErrorState onRetry={() => void productQuery.refetch()} />;
  }

  if (productQuery.isLoading || !product) {
    return (
      <div className="space-y-10">
        <Skeleton className="h-4 w-72" />
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="space-y-4 lg:col-span-6">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <div className="grid grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="aspect-square w-full rounded-md" />
              ))}
            </div>
          </div>
          <div className="space-y-5 lg:col-span-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-12 w-3/4" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-10 w-44" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  const maxStock = Math.max(1, product.stock);
  const isOutOfStock = product.stock <= 0;
  const resolvedPricing = resolveProductPricing(product);
  const hasActiveDiscount =
    resolvedPricing.discountStatus === 'active' &&
    typeof product.originalPrice === 'number' &&
    product.originalPrice > resolvedPricing.price;
  const discountPercent = hasActiveDiscount ? resolvedPricing.discountPercent : 0;

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    addToCart(product.id, qty);
    toast.success(t('toast.addedToCart'), {
      action: {
        label: t('toast.open'),
        onClick: () => useUiStore.getState().setCartOpen(true),
      },
    });
  };

  const breadcrumbItems = [
    { label: t('common.breadcrumbHome'), to: '/' },
    { label: t('nav.catalog'), to: '/catalog' },
    ...(category
      ? [
          {
            label: getLocalized(category.name, lang),
            to: `/category/${category.slug}`,
          },
        ]
      : []),
    { label: productName },
  ];

  return (
    <div className="space-y-14">
      <div>
        <Breadcrumbs items={breadcrumbItems} />

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6 lg:sticky lg:top-24 lg:self-start">
            <ProductGallery images={product.images} productName={productName} />
          </div>

          <div className="lg:col-span-6">
            {/* Contiguous Architectural Buy Box */}
            <div className="rounded-xl border border-lumex-mist/90 bg-white p-6 lumex-specular sm:p-8 space-y-6">
              <div className="space-y-2.5">
                {brand && (
                  <Link
                    to={`/brand/${brand.slug}`}
                    className="inline-block rounded-sm text-eyebrow uppercase text-lumex-mint-deep underline decoration-lumex-mint/70 underline-offset-4 hover:text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
                  >
                    {brand.name}
                  </Link>
                )}

                <h1 className="font-serif text-3xl leading-[1.12] font-semibold text-lumex-graphite sm:text-4xl">
                  {productName}
                </h1>

                <p className="font-mono text-caption text-lumex-stone">
                  {t('product.sku')}: {product.sku}
                </p>
              </div>

              <div className="space-y-1.5 border-y border-lumex-mist py-4">
                <div className="flex flex-wrap items-baseline gap-3">
                  <Money
                    amount={resolvedPricing.price}
                    className="text-2xl font-bold text-lumex-graphite sm:text-h2"
                  />
                  {hasActiveDiscount && product.originalPrice && (
                    <Money
                      amount={product.originalPrice}
                      className="text-base text-lumex-silver line-through"
                    />
                  )}
                  {discountPercent > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-sm bg-lumex-graphite px-2 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
                      <Spark size={9} />
                      <span>-{discountPercent}%</span>
                    </span>
                  )}
                </div>
                {hasActiveDiscount && product.discount?.endsAt && (
                  <p className="text-caption text-lumex-stone">
                    {t('product.discountUntil', {
                      date: formatShortDate(product.discount.endsAt, lang),
                    })}
                  </p>
                )}
              </div>

              <StockBadge stock={product.stock} />

              {/* Quantity + Primary Actions */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div
                    className="inline-flex h-12 items-center rounded-md border border-lumex-mist bg-lumex-sand/40"
                    role="group"
                    aria-label={t('product.qty')}
                  >
                    <button
                      type="button"
                      disabled={isOutOfStock || qty <= 1}
                      onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                      aria-label={t('product.decreaseQty')}
                      className="inline-flex h-full w-11 items-center justify-center text-lumex-graphite transition-colors hover:bg-lumex-sand disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
                    >
                      <Minus className="size-4" aria-hidden="true" />
                    </button>
                    <span
                      data-testid="product-qty-value"
                      className="min-w-10 px-2 text-center font-mono text-small font-semibold text-lumex-graphite tabular-nums"
                    >
                      {qty}
                    </span>
                    <button
                      type="button"
                      disabled={isOutOfStock || qty >= maxStock}
                      onClick={() =>
                        setQty((prev) => Math.min(maxStock, prev + 1))
                      }
                      aria-label={t('product.increaseQty')}
                      className="inline-flex h-full w-11 items-center justify-center text-lumex-graphite transition-colors hover:bg-lumex-sand disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <Button
                    type="button"
                    size="lg"
                    variant="obsidian"
                    disabled={isOutOfStock}
                    onClick={handleAddToCart}
                    className="flex-1 min-w-[200px]"
                  >
                    <ShoppingCart className="size-4 text-lumex-mint" aria-hidden="true" />
                    <span>{t('product.addToCart')}</span>
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setQuickOrderOpen(true)}
                    disabled={isOutOfStock}
                  >
                    <Zap className="size-4 text-lumex-mint-deep" aria-hidden="true" />
                    <span>{t('product.quickOrder')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => toast.info(t('toast.compareSoon'))}
                  >
                    <GitCompareArrows className="size-4" aria-hidden="true" />
                    <span>{t('product.compare')}</span>
                  </Button>
                </div>
              </div>

              {/* Integrated Key Specs & Delivery Ledger (unboxed inside buy box) */}
              {product.specs.length > 0 && (
                <div className="border-t border-lumex-mist pt-5 space-y-2.5">
                  <p className="text-eyebrow uppercase text-lumex-stone">
                    {t('product.keySpecs')}
                  </p>
                  <dl className="divide-y divide-lumex-mist/70 text-small">
                    {product.specs.slice(0, 3).map((spec, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-4 py-2"
                      >
                        <dt className="text-lumex-stone">
                          {getLocalized(spec.key, lang)}
                        </dt>
                        <dd className="font-mono font-medium text-lumex-graphite tabular-nums text-right">
                          {getLocalized(spec.value, lang)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <div className="flex items-center gap-2.5 border-t border-lumex-mist pt-4 text-small text-lumex-stone">
                <Truck className="size-4 shrink-0 text-lumex-mint-deep" aria-hidden="true" />
                <span>{t('product.deliveryLine')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Product Details Ledger */}
      <section className="rounded-xl border border-lumex-mist/85 bg-white p-6 lumex-specular sm:p-8">
        <Tabs defaultValue="description" className="w-full">
          <TabsList className="h-auto w-full flex-wrap justify-start gap-6 rounded-none border-b border-lumex-mist bg-transparent p-0">
            <TabsTrigger
              value="description"
              className="rounded-none border-b-2 border-transparent px-1 pt-1 pb-3 text-small font-medium text-lumex-stone transition-colors hover:text-lumex-graphite data-active:border-lumex-graphite data-active:bg-transparent data-active:font-semibold data-active:text-lumex-graphite data-active:shadow-none"
            >
              {t('product.tabs.description')}
            </TabsTrigger>
            <TabsTrigger
              value="specs"
              className="rounded-none border-b-2 border-transparent px-1 pt-1 pb-3 text-small font-medium text-lumex-stone transition-colors hover:text-lumex-graphite data-active:border-lumex-graphite data-active:bg-transparent data-active:font-semibold data-active:text-lumex-graphite data-active:shadow-none"
            >
              {t('product.tabs.specs')}
            </TabsTrigger>
            <TabsTrigger
              value="delivery"
              className="rounded-none border-b-2 border-transparent px-1 pt-1 pb-3 text-small font-medium text-lumex-stone transition-colors hover:text-lumex-graphite data-active:border-lumex-graphite data-active:bg-transparent data-active:font-semibold data-active:text-lumex-graphite data-active:shadow-none"
            >
              {t('product.tabs.delivery')}
            </TabsTrigger>
            <TabsTrigger
              value="reviews"
              className="rounded-none border-b-2 border-transparent px-1 pt-1 pb-3 text-small font-medium text-lumex-stone transition-colors hover:text-lumex-graphite data-active:border-lumex-graphite data-active:bg-transparent data-active:font-semibold data-active:text-lumex-graphite data-active:shadow-none"
            >
              {t('product.tabs.reviews')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="description" className="pt-6">
            <p className="max-w-3xl text-body leading-relaxed text-lumex-graphite">
              {productDescription}
            </p>
          </TabsContent>

          <TabsContent value="specs" className="pt-6">
            <div className="overflow-hidden rounded-lg border border-lumex-mist">
              <table className="w-full border-collapse text-small">
                <tbody>
                  {product.specs.map((spec, idx) => (
                    <tr
                      key={idx}
                      className={cn(
                        'border-b border-lumex-mist last:border-b-0',
                        idx % 2 === 1 ? 'bg-lumex-sand/45' : 'bg-white',
                      )}
                    >
                      <th
                        scope="row"
                        className="w-1/2 px-4 py-3 text-left font-medium text-lumex-stone"
                      >
                        {getLocalized(spec.key, lang)}
                      </th>
                      <td className="w-1/2 px-4 py-3 font-mono font-medium text-lumex-graphite tabular-nums">
                        {getLocalized(spec.value, lang)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="delivery" className="space-y-3 pt-6 text-body text-lumex-graphite">
            <p className="max-w-3xl">{t('product.tabs.deliveryText')}</p>
            <p className="max-w-3xl text-lumex-stone">
              {t('product.tabs.returnsText')}
            </p>
          </TabsContent>

          <TabsContent value="reviews" className="pt-6">
            <EmptyState
              title={t('product.tabs.noReviewsTitle')}
              description={t('product.tabs.noReviewsDesc')}
            />
          </TabsContent>
        </Tabs>
      </section>

      {/* Related pieces */}
      <section className="space-y-8 border-t border-lumex-mist pt-12">
        <EditorialHeader title={t('product.related')} />

        {relatedQuery.isError ? (
          <ErrorState onRetry={() => void relatedQuery.refetch()} />
        ) : (
          <ProductGrid
            products={relatedQuery.data ?? []}
            loading={relatedQuery.isLoading}
            skeletonCount={4}
            cols={4}
            brandsById={brandsById}
          />
        )}
      </section>

      <QuickOrderModal
        product={product}
        isOpen={quickOrderOpen}
        onClose={() => setQuickOrderOpen(false)}
      />
    </div>
  );
}
