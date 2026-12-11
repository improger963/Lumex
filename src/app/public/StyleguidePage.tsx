import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Info, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '../../components/admin/DataTable';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { cn } from '../../lib/utils';
import { StatusPill } from '../../components/admin/StatusPill';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
import { LumexImage } from '../../components/common/LumexImage';
import { Logo } from '../../components/layout/Logo';
import { Pagination } from '../../components/common/Pagination';
import { PriceBlock } from '../../components/common/PriceBlock';
import { QuantityStepper } from '../../components/common/QuantityStepper';
import { Stepper } from '../../components/common/Stepper';
import { StockBadge } from '../../components/common/StockBadge';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../components/ui/sheet';
import { Skeleton } from '../../components/ui/skeleton';
import { Switch } from '../../components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../components/ui/tooltip';
import { usePageSeo } from '../../lib/seo';

export function StyleguidePage() {
  const { t } = useTranslation();
  const [checked, setChecked] = useState(true);
  const [switched, setSwitched] = useState(true);
  const [radioVal, setRadioVal] = useState('opt-1');
  const [selectVal, setSelectVal] = useState('cordless');
  const [qty, setQty] = useState(2);
  const [stepId, setStepId] = useState<string | number>(2);
  const [page, setPage] = useState(2);

  usePageSeo({
    title: t('styleguide.title'),
    description: t('styleguide.subtitle'),
    canonical: null,
    robots: 'noindex,nofollow',
  });

  return (
    <TooltipProvider>
      <div className="space-y-8 py-4 sm:py-6">
        <Breadcrumbs
          items={[
            { label: t('common.breadcrumbHome'), to: '/' },
            { label: t('styleguide.title') },
          ]}
        />

        <div className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
              {t('styleguide.title')}
            </h1>
            <p className="max-w-2xl text-lead text-ink-muted">
              {t('styleguide.subtitle')}
            </p>
          </div>
          <LanguageSwitch />
        </div>

        <section className="space-y-5" aria-labelledby="sg-brand">
          <div className="space-y-2">
            <h2 id="sg-brand" className="font-heading text-section">
              {t('styleguide.brandTitle')}
            </h2>
            <p className="max-w-2xl text-small text-ink-muted">{t('styleguide.brandNote')}</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-card border border-border-subtle bg-surface p-6">
              <p className="text-caption font-semibold text-ink-muted">
                {t('styleguide.brandTile')}
              </p>
              <div className="mt-4 flex items-end gap-4">
                <LumexImage
                  src="/icon-512.png"
                  alt=""
                  fit="contain"
                  priority
                  className="size-14"
                  imgClassName="p-0 sm:p-0"
                />
                <LumexImage
                  src="/icon-192.png"
                  alt=""
                  fit="contain"
                  className="size-9"
                  imgClassName="p-0 sm:p-0"
                />
              </div>
            </div>
            <div className="rounded-card border border-border-subtle bg-surface p-6">
              <p className="text-caption font-semibold text-ink-muted">
                {t('styleguide.brandWordmark')}
              </p>
              <div className="mt-4 flex flex-col items-start gap-4">
                <Logo size="lg" />
                <Logo size="md" />
                <Logo size="sm" />
              </div>
              <div className="mt-4 rounded-control bg-surface-dark p-4">
                <Logo size="lg" variant="light" />
              </div>
            </div>
            <div className="rounded-card border border-border-subtle bg-surface p-6">
              <p className="text-caption font-semibold text-ink-muted">
                {t('styleguide.brandVoice')}
              </p>
              <p className="mt-4 font-heading text-h4 font-bold text-ink">{t('brand.tagline')}</p>
              <p className="mt-2 text-small text-ink-secondary">{t('brand.about')}</p>
            </div>
          </div>
        </section>

        <section className="space-y-5" aria-labelledby="sg-palette">
          <h2 id="sg-palette" className="font-heading text-section">{t('styleguide.paletteTitle')}</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['brand', 'bg-brand-800 text-white'],
              ['champagne', 'bg-champagne-100 text-ink'],
              ['warm', 'bg-surface-warm text-ink'],
              ['graphite', 'bg-surface-dark text-ink-inverse'],
            ].map(([name, colors]) => (
              <div key={name} className={cn('flex min-h-28 items-end rounded-card p-5 font-semibold', colors)}>{t(`styleguide.${name}`)}</div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {['shadow-0', 'shadow-1', 'shadow-2', 'shadow-3', 'shadow-4', 'shadow-5'].map((depth, level) => (
              <div key={depth} className={cn('rounded-card border border-border-subtle bg-surface px-4 py-6 text-caption', depth)}>{t('styleguide.depth', { level })}</div>
            ))}
          </div>
        </section>
        <section className="space-y-5 border-y border-border-default py-8" aria-labelledby="sg-type">
          <h2 id="sg-type" className="font-heading text-section">{t('styleguide.typographyTitle')}</h2>
          <div className="grid gap-6 lg:grid-cols-2">
            {(['hy', 'ru'] as const).map((language) => (
              <div key={language} lang={language} className="min-w-0 space-y-4">
                <p className="font-mono text-caption text-ink-muted">{language.toUpperCase()}</p>
                <h3 className="font-heading text-hero text-brand-900">{t('styleguide.sampleHeading', { lng: language })}</h3>
                <p className="text-body text-ink-secondary">{t('styleguide.sampleBody', { lng: language })}</p>
                <PriceBlock price={98000} originalPrice={115000} discountPercent={15} size="detail" />
                <Button>{t('product.addToCart', { lng: language })}</Button>
              </div>
            ))}
          </div>
        </section>

        {/* 1. Buttons & Status Pills */}
        <Card>
          <CardHeader>
            <CardTitle>{t('styleguide.actionsTitle')}</CardTitle>
            <CardDescription>
              {t('styleguide.actionsDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="default">{t('common.save')}</Button>
              <Button variant="obsidian">{t('styleguide.graphite')}</Button>
              <Button variant="secondary">{t('common.cancel')}</Button>
              <Button variant="outline">{t('common.viewAll')}</Button>
              <Button variant="ghost">{t('common.backHome')}</Button>
              <Button variant="destructive">{t('cart.remove')}</Button>
              <Button variant="default" loading>
                {t('common.loading')}
              </Button>
              <Button variant="secondary" disabled>
                {t('styleguide.sampleDisabled')}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button size="xs">XS</Button>
              <Button size="sm">SM</Button>
              <Button size="md">MD</Button>
              <Button size="lg">LG</Button>
              {(['icon-sm', 'icon-xs'] as const).map((size) => (
                <Button key={size} variant="outline" size={size} aria-label={`${t('common.save')} (${size})`}>
                  <Check aria-hidden="true" />
                </Button>
              ))}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button variant="outline" size="icon" aria-label={t('styleguide.toastSample')} />
                  }
                >
                  <Info className="size-4" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent>{t('styleguide.toastSample')}</TooltipContent>
              </Tooltip>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
              <Badge>{t('admin.common.active')}</Badge>
              <Badge variant="secondary">{t('admin.common.filters')}</Badge>
              <Badge variant="outline">LX-1001</Badge>
              <Badge variant="premium">{t('styleguide.premium')}</Badge>
              <Badge variant="discount">{t('styleguide.discount')} −15%</Badge>
              <Badge variant="status">{t('admin.common.active')}</Badge>
              {(['success', 'warning', 'destructive', 'info'] as const).map((variant) => (
                <Badge key={variant} variant={variant}>{t(`styleguide.${variant === 'destructive' ? 'danger' : variant}`)}</Badge>
              ))}
              {(['emerald', 'success', 'warning', 'danger', 'info', 'neutral'] as const).map((tone) => (
                <StatusPill key={tone} tone={tone} dot>{t(`styleguide.${tone}`)}</StatusPill>
              ))}
              <StockBadge stock={10} />
              <StockBadge stock={2} />
              <StockBadge stock={0} />
              <StatusBadge status="shipped" dot />
            </div>
          </CardContent>
        </Card>

        {/* 2. Forms & Controls */}
        <Card>
          <CardHeader>
            <CardTitle>{t('styleguide.formsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <FieldWrapper htmlFor="sg-input-default" label={t('styleguide.sampleInput')}>
                <Input id="sg-input-default" placeholder="Bosch GSR 18V-50" />
              </FieldWrapper>
              <FieldWrapper
                htmlFor="sg-input-error"
                label={t('styleguide.sampleError')}
                error={t('validation.required')}
              >
                <Input id="sg-input-error" aria-invalid="true" defaultValue="" />
              </FieldWrapper>
              <FieldWrapper htmlFor="sg-input-disabled" label={t('styleguide.sampleDisabled')}>
                <Input id="sg-input-disabled" disabled value="LX-1004" />
              </FieldWrapper>
              <FieldWrapper htmlFor="sg-textarea" label={t('styleguide.sampleTextarea')}>
                <Textarea id="sg-textarea" rows={3} placeholder={t('styleguide.sampleTextareaPlaceholder')} />
              </FieldWrapper>
              <FieldWrapper htmlFor="sg-textarea-error" label={t('styleguide.sampleError')} error={t('validation.required')}>
                <Textarea id="sg-textarea-error" aria-invalid="true" rows={2} />
              </FieldWrapper>
              <FieldWrapper htmlFor="sg-textarea-disabled" label={t('styleguide.sampleDisabled')}>
                <Textarea id="sg-textarea-disabled" disabled rows={2} value={t('styleguide.sampleBody')} />
              </FieldWrapper>
            </div>

            <div className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="sg-select">{t('catalog.filters.category')}</Label>
                <Select value={selectVal} onValueChange={(v) => v && setSelectVal(v)}>
                  <SelectTrigger id="sg-select" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cordless">{t('nav.catalog')}</SelectItem>
                    <SelectItem value="drills">GSR / GSB</SelectItem>
                    <SelectItem value="grinders">GWS</SelectItem>
                    <SelectItem value="disabled" disabled>{t('styleguide.sampleDisabled')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle p-3">
                <Label htmlFor="sg-checkbox" className="cursor-pointer">
                  {t('catalog.filters.inStockOnly')}
                </Label>
                <Checkbox
                  id="sg-checkbox"
                  checked={checked}
                  onCheckedChange={(v) => setChecked(Boolean(v))}
                />
              </div>

              <div className="flex min-h-11 items-center justify-between rounded-control border border-border-subtle p-3">
                <Label htmlFor="sg-switch" className="cursor-pointer">
                  {t('catalog.filterDiscounted')}
                </Label>
                <Switch
                  id="sg-switch"
                  checked={switched}
                  onCheckedChange={(v) => setSwitched(Boolean(v))}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="sg-select-disabled">{t('styleguide.sampleDisabled')}</Label>
                <Select disabled value="disabled">
                  <SelectTrigger id="sg-select-disabled" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="disabled">{t('styleguide.sampleDisabled')}</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="flex min-h-11 flex-wrap items-center gap-4">
                <Label htmlFor="sg-checkbox-disabled">{t('styleguide.sampleDisabled')}</Label>
                <Checkbox id="sg-checkbox-disabled" checked disabled />
                <Switch disabled checked aria-label={t('styleguide.sampleDisabled')} />
              </div>
              <FieldWrapper htmlFor="sg-checkbox-error" label={t('styleguide.sampleError')} error={t('validation.required')}>
                <Checkbox id="sg-checkbox-error" aria-invalid="true" />
              </FieldWrapper>
              <RadioGroup value={radioVal} onValueChange={setRadioVal} className="space-y-2">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-border-subtle p-3 text-small">
                  <RadioGroupItem value="opt-1" />
                  <span>{t('checkout.payment.cash')}</span>
                </label>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-border-subtle p-3 text-small">
                  <RadioGroupItem value="opt-2" />
                  <span>{t('checkout.payment.transfer')}</span>
                </label>
                <label className="flex min-h-11 items-center gap-3 p-3 text-small text-ink-muted">
                  <RadioGroupItem value="opt-disabled" disabled />
                  <span>{t('styleguide.sampleDisabled')}</span>
                </label>
              </RadioGroup>
            </div>
          </CardContent>
        </Card>

        {/* 3. Tabs, Table & Feedback */}
        <Card>
          <CardHeader>
            <CardTitle>{t('styleguide.feedbackTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <Tabs defaultValue="table">
              <TabsList className="h-auto w-full flex-wrap justify-start">
                <TabsTrigger value="table">{t('styleguide.table')}</TabsTrigger>
                <TabsTrigger value="skeleton">{t('styleguide.skeleton')}</TabsTrigger>
                <TabsTrigger value="empty">{t('styleguide.empty')}</TabsTrigger>
                <TabsTrigger value="error">{t('styleguide.error')}</TabsTrigger>
              </TabsList>

              <TabsContent value="table" className="pt-4">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>SKU</TableHead>
                      <TableHead>{t('admin.products.columns.product')}</TableHead>
                      <TableHead>{t('admin.products.columns.status')}</TableHead>
                      <TableHead className="text-right">{t('admin.orders.columns.total')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="font-mono text-caption">LX-1001</TableCell>
                      <TableCell className="font-medium">Bosch GSR 18V-50</TableCell>
                      <TableCell>
                        <StatusPill tone="success" dot>
                          <Check className="size-3" aria-hidden="true" />
                          <span>{t('product.inStock')}</span>
                        </StatusPill>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        115 000 ֏
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </TabsContent>

              <TabsContent value="skeleton" className="space-y-3 pt-4">
                <Skeleton className="h-10 w-1/2 rounded-control" />
                <Skeleton className="h-20 w-full rounded-card" />
              </TabsContent>

              <TabsContent value="empty" className="pt-4">
                <EmptyState
                  title={t('common.emptyTitle')}
                  description={t('common.emptyDescription')}
                  action={
                    <Button size="sm" variant="secondary">
                      <Sparkles className="size-4" aria-hidden="true" />
                      <span>{t('admin.common.reset')}</span>
                    </Button>
                  }
                />
              </TabsContent>

              <TabsContent value="error" className="pt-4">
                <ErrorState onRetry={() => toast.info(t('common.retry'))} />
              </TabsContent>
            </Tabs>

            <Tabs defaultValue="selected">
              <TabsList variant="line" className="h-auto w-full flex-wrap justify-start">
                <TabsTrigger value="selected">{t('styleguide.emerald')}</TabsTrigger>
                <TabsTrigger value="available">{t('styleguide.neutral')}</TabsTrigger>
                <TabsTrigger value="disabled" disabled>{t('styleguide.sampleDisabled')}</TabsTrigger>
              </TabsList>
              <TabsContent value="selected">{t('styleguide.sampleHeading')}</TabsContent>
              <TabsContent value="available">{t('styleguide.sampleBody')}</TabsContent>
            </Tabs>
            <h3 className="font-heading text-h3">{t('styleguide.dataTable')}</h3>
            <DataTable
              density="compact"
              data={[{ sku: 'LX-1001', name: t('styleguide.sampleHeading'), total: '115 000 ֏' }]}
              columns={[
                { accessorKey: 'sku', header: t('product.sku') },
                { accessorKey: 'name', header: t('admin.products.columns.product') },
                { accessorKey: 'total', header: t('admin.orders.columns.total'), meta: { align: 'right' } },
              ]}
            />
            <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-4">
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" />}>{t('styleguide.menu')}</DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => toast.success(t('styleguide.toastSample'))}>{t('common.save')}</DropdownMenuItem>
                  <DropdownMenuItem disabled>{t('styleguide.sampleDisabled')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Dialog>
                <DialogTrigger render={<Button variant="secondary" />}>
                  {t('styleguide.openDialog')}
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>{t('styleguide.dialogTitle')}</DialogTitle>
                    <DialogDescription>{t('styleguide.dialogDesc')}</DialogDescription>
                  </DialogHeader>
                  <DialogFooter showCloseButton>
                    <Button>{t('common.save')}</Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              {(['right', 'left', 'top', 'bottom'] as const).map((side) => (
                <Sheet key={side}>
                  <SheetTrigger render={<Button variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal py-2" />}>
                    {t('styleguide.openDrawer')} · {t(`admin.cms.option.${side}`)}
                  </SheetTrigger>
                  <SheetContent side={side}>
                    <SheetHeader>
                      <SheetTitle>{t('styleguide.drawerTitle')}</SheetTitle>
                    </SheetHeader>
                    <div className="p-4 text-small text-ink-muted">
                      {t('styleguide.dialogDesc')}
                    </div>
                  </SheetContent>
                </Sheet>
              ))}

              <Button
                type="button"
                variant="default"
                onClick={() => toast.success(t('styleguide.toastSample'))}
              >
                {t('styleguide.triggerToast')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* 4. Commerce Components & Stepper */}
        <Card>
          <CardHeader>
            <CardTitle>{t('styleguide.commerceTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-6">
              <QuantityStepper
                value={qty}
                min={1}
                max={10}
                onChange={setQty}
                decreaseLabel={t('product.decreaseQty')}
                increaseLabel={t('product.increaseQty')}
                groupLabel={t('product.qty')}
              />
              <PriceBlock price={98000} originalPrice={115000} discountPercent={15} size="lg" />
            </div>

            <Stepper
              ariaLabel={t('checkout.title')}
              activeId={stepId}
              onStepClick={setStepId}
              steps={[
                { id: 1, label: t('checkout.steps.contact'), done: true },
                { id: 2, label: t('checkout.steps.shipping') },
                { id: 3, label: t('checkout.steps.payment') },
              ]}
            />

            <Pagination
              page={page}
              totalPages={6}
              onPageChange={setPage}
              scrollToTop={false}
            />
          </CardContent>
        </Card>
      </div>
    </TooltipProvider>
  );
}
