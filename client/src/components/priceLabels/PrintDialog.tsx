import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Printer } from 'lucide-react';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { Switch } from '../ui/switch';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '../ui/select';
import { Input } from '../ui/input';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody, DialogFooter,
} from '../ui/dialog';
import { PAPER_FORMATS, MM_TO_PX, orientedSize } from '../../lib/priceLabels/geometry';
import { buildPages, type PrintUnit, type PageDescriptor } from '../../lib/priceLabels/print';
import type { RenderContext } from '../../lib/priceLabels/render';
import type { DesignerDoc } from '../../lib/priceLabels/designer';
import type { PriceLabelPrintPreferences, PriceLabelData, StoreInfo } from '../../lib/priceLabels/types';
import { LabelSvg } from './LabelSvg';

/**
 * The print surface (§11).
 *
 * Preview and output are literally the same React tree (`PrintSheets`) fed the same
 * page descriptors from `buildPages`, so there is no second layout engine to drift. The
 * real print runs inside a throwaway same-origin iframe that:
 *   • copies the app's stylesheet/font <link>s so Armenian/Russian vector text survives,
 *   • sets an exact millimetre `@page` box for the chosen paper or label size, and
 *   • contains ONLY the label pages — never the admin sidebar, header or dialogs.
 *
 * "Save as PDF" is the same browser print path (honest — we never fake a direct printer
 * connection). Codes are encoded synchronously before print; images are awaited, and
 * `document.fonts.ready` is awaited so a glyph is never substituted mid-print.
 */

export interface RenderJob {
  data: PriceLabelData | null;
  store: StoreInfo;
  locale: 'hy' | 'ru';
}

interface PrintDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc: DesignerDoc;
  jobs: RenderJob[];
  defaultPrint: PriceLabelPrintPreferences;
  onPrinted?: (labelCount: number, mode: 'standard' | 'thermal', languages: string[]) => void;
}

export function PrintDialog({ open, onOpenChange, doc, jobs, defaultPrint, onPrinted }: PrintDialogProps) {
  const { t } = useTranslation();
  const [print, setPrint] = useState<PriceLabelPrintPreferences>(defaultPrint);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) setPrint(defaultPrint); }, [open, defaultPrint]);

  const { w: labelW, h: labelH } = orientedSize(doc.widthMm, doc.heightMm, doc.orientation);

  const pages = useMemo<PageDescriptor[]>(() => {
    const units: PrintUnit[] = jobs.map((_, i) => ({ doc, jobIndex: i, locale: jobs[i].locale }));
    return buildPages(units, print);
  }, [doc, jobs, print]);

  const totalLabels = jobs.length;
  const patch = (p: Partial<PriceLabelPrintPreferences>) => setPrint((prev) => ({ ...prev, ...p }));

  async function handlePrint() {
    if (totalLabels === 0) { toast.error(t('priceLabels.print.noJobs')); return; }
    setBusy(true);
    try {
      await printSheets(pages, doc, jobs, print);
      onPrinted?.(totalLabels, print.mode, [...new Set(jobs.map((j) => j.locale))]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('priceLabels.print.failed'));
    } finally {
      setBusy(false);
    }
  }

  const pagePreviewScale = print.mode === 'thermal' ? 2.2 : 0.9;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>{t('priceLabels.print.title')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex gap-5 overflow-hidden">
          {/* Options */}
          <div className="w-60 shrink-0 space-y-3 overflow-y-auto pr-1">
            <Field label={t('priceLabels.print.mode')}>
              <Select value={print.mode} onValueChange={(v) => patch({ mode: v as 'standard' | 'thermal' })}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">{t('priceLabels.print.standard')}</SelectItem>
                  <SelectItem value="thermal">{t('priceLabels.print.thermal')}</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            {print.mode === 'standard' && (
              <>
                <Field label={t('priceLabels.print.paper')}>
                  <Select value={print.paper ?? 'A4'} onValueChange={(v) => patch({ paper: v ?? undefined })}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAPER_FORMATS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}
                      <SelectItem value="custom">{t('priceLabels.print.custom')}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                {print.paper === 'custom' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={t('priceLabels.print.widthMm')}>
                      <Input type="number" className="h-9" value={print.customWidthMm ?? 210} onChange={(e) => patch({ customWidthMm: Number(e.target.value) })} />
                    </Field>
                    <Field label={t('priceLabels.print.heightMm')}>
                      <Input type="number" className="h-9" value={print.customHeightMm ?? 297} onChange={(e) => patch({ customHeightMm: Number(e.target.value) })} />
                    </Field>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <Field label={t('priceLabels.print.marginMm')}>
                    <Input type="number" min={0} className="h-9" value={print.marginMm ?? 4} onChange={(e) => patch({ marginMm: Number(e.target.value) })} />
                  </Field>
                  <Field label={t('priceLabels.print.gapMm')}>
                    <Input type="number" min={0} className="h-9" value={print.gapMm ?? 2} onChange={(e) => patch({ gapMm: Number(e.target.value) })} />
                  </Field>
                </div>
                <ToggleRow label={t('priceLabels.print.landscape')} checked={Boolean(print.landscape)} onChange={(c) => patch({ landscape: c })} />
              </>
            )}

            {print.mode === 'thermal' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('priceLabels.print.offsetX')}>
                  <Input type="number" step={0.5} className="h-9" value={print.offsetXmm ?? 0} onChange={(e) => patch({ offsetXmm: Number(e.target.value) })} />
                </Field>
                <Field label={t('priceLabels.print.offsetY')}>
                  <Input type="number" step={0.5} className="h-9" value={print.offsetYmm ?? 0} onChange={(e) => patch({ offsetYmm: Number(e.target.value) })} />
                </Field>
              </div>
            )}

            <ToggleRow label={t('priceLabels.print.blackWhite')} checked={Boolean(print.blackWhite)} onChange={(c) => patch({ blackWhite: c })} />

            <div className="rounded-md bg-[var(--surface-muted)] p-3 text-xs text-[var(--ink-secondary)]">
              <p>{t('priceLabels.print.summary', { labels: totalLabels, pages: pages.length })}</p>
              <p className="mt-1 text-[var(--ink-muted)]">{t('priceLabels.print.sizeHint', { w: labelW, h: labelH })}</p>
            </div>
          </div>

          {/* Preview */}
          <div className="min-w-0 flex-1 overflow-y-auto rounded-lg bg-[var(--bg-page)] p-4">
            <PrintSheets pages={pages} doc={doc} jobs={jobs} unit="px" scale={pagePreviewScale} />
          </div>
        </DialogBody>
        <DialogFooter>
          <p className="mr-auto hidden text-xs text-[var(--ink-muted)] sm:block">{t('priceLabels.print.honest')}</p>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('priceLabels.print.cancel')}</Button>
          <Button onClick={handlePrint} disabled={busy}>
            {busy ? t('priceLabels.print.preparing') : <><Printer className="size-4" /> {t('priceLabels.print.print')}</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><Label className="mb-1 text-xs font-medium text-[var(--ink-secondary)]">{label}</Label>{children}</div>;
}
function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (c: boolean) => void }) {
  return (
    <label className="flex items-center justify-between text-xs text-[var(--ink-secondary)]">
      {label}<Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

interface SheetsProps {
  pages: PageDescriptor[];
  doc: DesignerDoc;
  jobs: RenderJob[];
  unit: 'px' | 'mm';
  scale?: number;
}

/** The one page/label layout tree, shared by the preview and the print iframe (§11). */
function PrintSheets({ pages, doc, jobs, unit, scale = 1 }: SheetsProps) {
  return (
    <div className="lumex-print-root">
      {pages.map((page, pi) => {
        const pageW = page.widthMm * (unit === 'px' ? MM_TO_PX * scale : 1);
        const pageH = page.heightMm * (unit === 'px' ? MM_TO_PX * scale : 1);
        const mm = (v: number) => (unit === 'px' ? `${v * MM_TO_PX * scale}px` : `${v}mm`);
        return (
          <div key={pi} className="lumex-print-page" style={{ position: 'relative', width: pageW, height: pageH, background: '#fff', overflow: 'hidden' }}>
            {page.cells.map((cell, ci) => {
              const job = jobs[cell.unit.jobIndex];
              const ctx: RenderContext = { data: job.data, store: job.store, locale: job.locale };
              return (
                <div
                  key={ci}
                  className={page.blackWhite ? 'lumex-bw' : undefined}
                  style={{
                    position: 'absolute',
                    left: mm(cell.x),
                    top: mm(cell.y),
                    width: mm(page.labelW),
                    height: mm(page.labelH),
                    outline: page.cutGuides ? `${unit === 'px' ? 1 : 0.2}px dashed #9ca3af` : undefined,
                  }}
                >
                  <LabelSvg
                    widthMm={doc.widthMm}
                    heightMm={doc.heightMm}
                    orientation={doc.orientation}
                    layout={doc.layout}
                    elements={doc.elements}
                    ctx={ctx}
                    mode="final"
                    style={{ width: mm(page.labelW), height: mm(page.labelH), display: 'block' }}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// --- real print via an isolated iframe -----------------------------------

async function printSheets(pages: PageDescriptor[], doc: DesignerDoc, jobs: RenderJob[], print: PriceLabelPrintPreferences): Promise<void> {
  const page0 = pages[0];
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  document.body.appendChild(iframe);

  const idoc = iframe.contentDocument;
  const iwin = iframe.contentWindow;
  if (!idoc || !iwin) { iframe.remove(); throw new Error('print blocked'); }

  const origin = `${window.location.protocol}//${window.location.host}`;
  idoc.open();
  idoc.write('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
  idoc.close();

  const head = idoc.head;
  // Same-origin base so relative media URLs (/storage/…) resolve inside the iframe.
  const base = idoc.createElement('base');
  base.href = origin + '/';
  head.appendChild(base);

  // Copy the app's own stylesheets and inline styles so @font-face and the design
  // tokens (and therefore Armenian/Russian glyph coverage) are available when printing.
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    head.appendChild(node.cloneNode(true));
  });

  const pageStyle = idoc.createElement('style');
  pageStyle.textContent = `
    @page { size: ${page0.widthMm}mm ${page0.heightMm}mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: #fff; }
    .lumex-print-page { page-break-after: always; break-after: page; }
    .lumex-print-page:last-child { page-break-after: auto; break-after: auto; }
    .lumex-bw { filter: grayscale(1) contrast(1.05); }
  `;
  head.appendChild(pageStyle);

  const container = idoc.createElement('div');
  idoc.body.appendChild(container);

  let root: Root | null = null;
  try {
    root = createRoot(container);
    root.render(<PrintSheets pages={pages} doc={doc} jobs={jobs} unit="mm" />);

    // Let React paint, then wait for fonts and every label image to be ready (§11).
    await nextFrame();
    await waitForFonts(iwin);
    await waitForImages(idoc);
    iwin.focus();
    iwin.print();
  } finally {
    // Give the print dialog time to snapshot before teardown.
    window.setTimeout(() => {
      root?.unmount();
      iframe.remove();
    }, 1500);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function waitForFonts(win: Window): Promise<void> {
  try {
    const fonts = (win.document as Document & { fonts?: FontFaceSet }).fonts;
    if (fonts) await fonts.ready;
  } catch {
    // Font readiness is best-effort; printing still proceeds.
  }
}

async function waitForImages(doc: Document, timeoutMs = 8000): Promise<void> {
  const images = Array.from(doc.querySelectorAll('img, image'));
  const pending = images
    .filter((el) => {
      const href = el instanceof HTMLImageElement ? el.currentSrc || el.src : el.getAttribute('href');
      return Boolean(href);
    })
    .map((el) => new Promise<void>((resolve) => {
      const done = () => resolve();
      if (el instanceof HTMLImageElement) {
        if (el.complete) return resolve();
        el.addEventListener('load', done, { once: true });
        el.addEventListener('error', done, { once: true });
      } else {
        // SVG <image>: probe via a throwaway Image so we still wait for decode.
        const href = el.getAttribute('href');
        if (!href) return resolve();
        const probe = new window.Image();
        probe.onload = done;
        probe.onerror = done;
        probe.src = href;
      }
    }));
  if (pending.length === 0) return;
  await Promise.race([Promise.all(pending), new Promise((r) => setTimeout(r, timeoutMs))]);
}
