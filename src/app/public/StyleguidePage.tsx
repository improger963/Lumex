import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Info, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { StatusPill } from '../../components/admin/StatusPill';
import { Breadcrumbs } from '../../components/common/Breadcrumbs';
import { EmptyState } from '../../components/common/EmptyState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { LanguageSwitch } from '../../components/common/LanguageSwitch';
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
    title: `${t('styleguide.title')} — LUMEX`,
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
          <div className="space-y-1.5">
            <h1 className="font-heading text-h2 font-extrabold tracking-tight text-ink sm:text-h1">
              {t('styleguide.title')}
            </h1>
            <p className="max-w-2xl text-lead text-ink-muted">
              {t('styleguide.subtitle')}
            </p>
          </div>
          <LanguageSwitch />
        </div>

        {/* 1. Buttons & Status Pills */}
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader>
            <CardTitle className="font-heading text-h3 text-ink">
              {t('styleguide.actionsTitle')}
            </CardTitle>
            <CardDescription className="text-ink-muted">
              Button variants, sizes, disabled/loading states & StatusPill tones
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="default">{t('common.save')}</Button>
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
              <StatusPill tone="emerald" dot>Emerald</StatusPill>
              <StatusPill tone="success" dot>Success</StatusPill>
              <StatusPill tone="warning" dot>Warning</StatusPill>
              <StatusPill tone="danger" dot>Danger</StatusPill>
              <StatusPill tone="info" dot>Info</StatusPill>
              <StatusPill tone="neutral" dot>Neutral</StatusPill>
              <StockBadge stock={10} />
              <StockBadge stock={2} />
              <StockBadge stock={0} />
              <StatusBadge status="shipped" dot />
            </div>
          </CardContent>
        </Card>

        {/* 2. Forms & Controls */}
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader>
            <CardTitle className="font-heading text-h3 text-ink">
              {t('styleguide.formsTitle')}
            </CardTitle>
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
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between rounded-control border border-border-subtle p-3">
                <Label htmlFor="sg-checkbox" className="cursor-pointer">
                  {t('catalog.filters.inStockOnly')}
                </Label>
                <Checkbox
                  id="sg-checkbox"
                  checked={checked}
                  onCheckedChange={(v) => setChecked(Boolean(v))}
                />
              </div>

              <div className="flex items-center justify-between rounded-control border border-border-subtle p-3">
                <Label htmlFor="sg-switch" className="cursor-pointer">
                  {t('catalog.filterDiscounted')}
                </Label>
                <Switch
                  id="sg-switch"
                  checked={switched}
                  onCheckedChange={(v) => setSwitched(Boolean(v))}
                />
              </div>

              <RadioGroup value={radioVal} onValueChange={setRadioVal} className="space-y-2">
                <label className="flex cursor-pointer items-center gap-2.5 rounded-control border border-border-subtle p-3 text-small">
                  <RadioGroupItem value="opt-1" />
                  <span>{t('checkout.payment.cash')}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-control border border-border-subtle p-3 text-small">
                  <RadioGroupItem value="opt-2" />
                  <span>{t('checkout.payment.transfer')}</span>
                </label>
              </RadioGroup>
            </div>
          </CardContent>
        </Card>

        {/* 3. Tabs, Table & Feedback */}
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader>
            <CardTitle className="font-heading text-h3 text-ink">
              {t('styleguide.feedbackTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <Tabs defaultValue="table">
              <TabsList>
                <TabsTrigger value="table">Table</TabsTrigger>
                <TabsTrigger value="skeleton">Skeleton</TabsTrigger>
                <TabsTrigger value="empty">EmptyState</TabsTrigger>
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
            </Tabs>

            <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-4">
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

              <Sheet>
                <SheetTrigger render={<Button variant="outline" />}>
                  {t('styleguide.openDrawer')}
                </SheetTrigger>
                <SheetContent>
                  <SheetHeader>
                    <SheetTitle>{t('styleguide.drawerTitle')}</SheetTitle>
                  </SheetHeader>
                  <div className="p-4 text-small text-ink-muted">
                    {t('styleguide.dialogDesc')}
                  </div>
                </SheetContent>
              </Sheet>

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
        <Card className="rounded-card border-border-subtle bg-surface shadow-1">
          <CardHeader>
            <CardTitle className="font-heading text-h3 text-ink">
              {t('styleguide.commerceTitle')}
            </CardTitle>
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
