import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Eye, Monitor, Smartphone } from 'lucide-react';
import {
  AddRowButton,
  DateTimeField,
  ItemShell,
  LocalizedField,
  NumberField,
  Section,
  SelectField,
  TextField,
  ToggleField,
} from './contentFields';
import { MediaPickerField } from './MediaPickerField';
import { HeroCarousel } from '../../home/HeroCarousel';
import { Button } from '../../ui/button';
import { validateWindow } from '../../../lib/armeniaTime';
import { cn } from '../../../lib/utils';
import type {
  HeroSlide,
  HeroSlideAlign,
  HeroSlideFocal,
  HeroSlideTextTheme,
  HeroSlidesContent,
  HeroTransition,
  LocalizedString,
} from '../../../services/types';

/**
 * Campaign carousel editor (Workstream 08A).
 *
 * Every value the storefront renders is editable here — artwork (desktop and
 * mobile), copy in both locales, destinations, alignment, overlay strength,
 * focal point and the scheduling window — and the change still flows through
 * the existing draft → publish → history pipeline of the content editor shell.
 */

const L = (): LocalizedString => ({ hy: '', ru: '' });

function uid(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

function isSafeDestination(url: string): boolean {
  if (!url.trim()) return true;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  return /^https?:\/\/.+/i.test(url.trim());
}

function withOrder(slides: HeroSlide[]): HeroSlide[] {
  return slides.map((slide, index) => ({ ...slide, order: index }));
}

function newSlide(order: number): HeroSlide {
  return {
    id: uid('slide'),
    enabled: true,
    order,
    heading: L(),
    description: L(),
    primaryCta: { label: L(), url: '' },
    align: 'left',
    textTheme: 'light',
    overlayIntensity: 55,
    focal: 'center',
  };
}

export function HeroSlidesEditor({
  value,
  onChange,
}: {
  value: HeroSlidesContent;
  onChange: (next: HeroSlidesContent) => void;
}) {
  const { t } = useTranslation();
  const slides = value.slides;
  const [previewMobile, setPreviewMobile] = useState(false);

  const set = (patch: Partial<HeroSlidesContent>) =>
    onChange({ ...value, ...patch });
  const setSlides = (next: HeroSlide[]) => set({ slides: withOrder(next) });
  const update = (index: number, patch: Partial<HeroSlide>) =>
    setSlides(slides.map((slide, i) => (i === index ? { ...slide, ...patch } : slide)));

  const alignOptions: { value: HeroSlideAlign; label: string }[] = [
    { value: 'left', label: t('admin.cms.option.left') },
    { value: 'center', label: t('admin.cms.option.center') },
    { value: 'right', label: t('admin.cms.option.right') },
  ];
  const themeOptions: { value: HeroSlideTextTheme; label: string }[] = [
    { value: 'light', label: t('admin.cms.option.light') },
    { value: 'dark', label: t('admin.cms.option.dark') },
  ];
  const focalOptions: { value: HeroSlideFocal; label: string }[] = [
    { value: 'center', label: t('admin.cms.option.center') },
    { value: 'top', label: t('admin.cms.option.top') },
    { value: 'bottom', label: t('admin.cms.option.bottom') },
    { value: 'left', label: t('admin.cms.option.left') },
    { value: 'right', label: t('admin.cms.option.right') },
  ];
  const transitionOptions: { value: HeroTransition; label: string }[] = [
    { value: 'fade', label: t('admin.cms.hero.transitionFade') },
    { value: 'slide', label: t('admin.cms.hero.transitionSlide') },
  ];

  return (
    <div className="space-y-5">
      <Section
        title={t('admin.cms.hero.rotation')}
        description={t('admin.cms.hero.rotationHint')}
      >
        <ToggleField
          id="hero-enabled"
          label={t('admin.cms.field.enabled')}
          checked={value.enabled}
          onChange={(enabled) => set({ enabled })}
          hint={t('admin.cms.hero.enabledHint')}
        />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <NumberField
            id="hero-autoplay"
            label={t('admin.cms.hero.autoplay')}
            value={value.autoplayMs}
            min={0}
            max={30000}
            onChange={(autoplayMs) => set({ autoplayMs })}
            hint={t('admin.cms.hero.autoplayHint')}
          />
          <SelectField
            id="hero-transition"
            label={t('admin.cms.hero.transition')}
            value={value.transition}
            options={transitionOptions}
            onChange={(next) => set({ transition: next as HeroTransition })}
          />
        </div>
      </Section>

      <Section title={t('admin.cms.hero.preview')} description={t('admin.cms.hero.previewHint')}>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={previewMobile ? 'secondary' : 'default'}
            size="sm"
            className="h-11"
            aria-pressed={!previewMobile}
            onClick={() => setPreviewMobile(false)}
          >
            <Monitor className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.hero.previewDesktop')}</span>
          </Button>
          <Button
            type="button"
            variant={previewMobile ? 'default' : 'secondary'}
            size="sm"
            className="h-11"
            aria-pressed={previewMobile}
            onClick={() => setPreviewMobile(true)}
          >
            <Smartphone className="size-4" aria-hidden="true" />
            <span>{t('admin.cms.hero.previewMobile')}</span>
          </Button>
        </div>

        {slides.length === 0 ? (
          <p className="flex items-center gap-2 rounded-control border border-dashed border-border-strong p-4 text-small text-ink-muted">
            <Eye className="size-4 shrink-0" aria-hidden="true" />
            {t('admin.cms.hero.empty')}
          </p>
        ) : (
          <div className={cn('min-w-0', previewMobile && 'mx-auto w-full max-w-[375px]')}>
            <HeroCarousel
              config={{ ...value, autoplayMs: 0 }}
              slides={slides}
              forceMobile={previewMobile}
              className={previewMobile ? 'h-[520px]' : 'h-[360px] sm:h-[380px] lg:h-[400px]'}
            />
          </div>
        )}
      </Section>

      <Section
        title={t('admin.cms.hero.slides')}
        description={t('admin.cms.hero.slidesHint')}
        actions={
          <AddRowButton
            label={t('admin.cms.hero.addSlide')}
            onClick={() => setSlides([...slides, newSlide(slides.length)])}
          />
        }
      >
        {slides.length === 0 ? (
          <p className="text-caption text-ink-muted">{t('admin.cms.hero.empty')}</p>
        ) : (
          slides.map((slide, index) => {
            const windowError = validateWindow(slide.startsAt, slide.endsAt);
            const problems: string[] = [];
            if (!slide.heading.hy.trim() && !slide.heading.ru.trim() && !slide.imageMediaId && !slide.imageUrl) {
              problems.push(t('admin.cms.hero.errorContent'));
            }
            if (!isSafeDestination(slide.primaryCta?.url ?? '')) {
              problems.push(t('admin.cms.hero.errorPrimaryUrl'));
            }
            if (!isSafeDestination(slide.secondaryCta?.url ?? '')) {
              problems.push(t('admin.cms.hero.errorSecondaryUrl'));
            }
            if (windowError) problems.push(t('admin.cms.hero.errorWindow'));
            const cta = slide.primaryCta ?? { label: L(), url: '' };
            const secondary = slide.secondaryCta ?? { label: L(), url: '' };
            return (
              <ItemShell
                key={slide.id}
                index={index}
                count={slides.length}
                title={
                  slide.heading.hy ||
                  slide.heading.ru ||
                  `${t('admin.cms.hero.slide')} ${index + 1}`
                }
                onMove={(from, to) => {
                  const next = [...slides];
                  const [moved] = next.splice(from, 1);
                  next.splice(to, 0, moved);
                  setSlides(next);
                }}
                onRemove={(i) => setSlides(slides.filter((_, idx) => idx !== i))}
                onDuplicate={() => {
                  const next = [...slides];
                  next.splice(index + 1, 0, {
                    ...slide,
                    id: uid('slide'),
                    heading: { ...slide.heading },
                    description: { ...slide.description },
                    label: slide.label ? { ...slide.label } : undefined,
                    primaryCta: slide.primaryCta
                      ? { ...slide.primaryCta, label: { ...slide.primaryCta.label } }
                      : undefined,
                    secondaryCta: slide.secondaryCta
                      ? { ...slide.secondaryCta, label: { ...slide.secondaryCta.label } }
                      : undefined,
                  });
                  setSlides(next);
                }}
                confirmRemove
              >
                {problems.length > 0 && (
                  <ul className="space-y-1 rounded-control bg-status-danger-soft/60 p-2.5">
                    {problems.map((problem) => (
                      <li
                        key={problem}
                        className="flex items-start gap-2 text-caption text-lumex-error-text"
                      >
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>{problem}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <ToggleField
                  id={`hero-slide-en-${slide.id}`}
                  label={t('admin.cms.field.enabled')}
                  checked={slide.enabled}
                  onChange={(enabled) => update(index, { enabled })}
                />

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <MediaPickerField
                    id={`hero-slide-image-${slide.id}`}
                    label={t('admin.cms.field.desktopImage')}
                    value={slide.imageMediaId}
                    fallbackUrl={slide.imageUrl}
                    hint={t('admin.cms.hero.desktopImageHint')}
                    onChange={(imageMediaId) => update(index, { imageMediaId })}
                  />
                  <MediaPickerField
                    id={`hero-slide-mobile-${slide.id}`}
                    label={t('admin.cms.field.mobileImage')}
                    value={slide.mobileImageMediaId}
                    fallbackUrl={slide.mobileImageUrl ?? slide.imageUrl}
                    hint={t('admin.cms.hero.mobileImageHint')}
                    onChange={(mobileImageMediaId) => update(index, { mobileImageMediaId })}
                  />
                </div>

                <LocalizedField
                  idPrefix={`hero-slide-label-${slide.id}`}
                  label={t('admin.cms.field.label')}
                  value={slide.label ?? L()}
                  onChange={(label) => update(index, { label })}
                />
                <LocalizedField
                  idPrefix={`hero-slide-heading-${slide.id}`}
                  label={t('admin.cms.field.headline')}
                  value={slide.heading}
                  onChange={(heading) => update(index, { heading })}
                />
                <LocalizedField
                  idPrefix={`hero-slide-desc-${slide.id}`}
                  label={t('admin.cms.field.subtext')}
                  value={slide.description}
                  onChange={(description) => update(index, { description })}
                  multiline
                  rows={2}
                />

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <SelectField
                    id={`hero-slide-align-${slide.id}`}
                    label={t('admin.cms.field.align')}
                    value={slide.align}
                    options={alignOptions}
                    onChange={(next) => update(index, { align: next as HeroSlideAlign })}
                  />
                  <SelectField
                    id={`hero-slide-theme-${slide.id}`}
                    label={t('admin.cms.field.textTheme')}
                    value={slide.textTheme}
                    options={themeOptions}
                    onChange={(next) => update(index, { textTheme: next as HeroSlideTextTheme })}
                  />
                  <NumberField
                    id={`hero-slide-overlay-${slide.id}`}
                    label={t('admin.cms.field.overlay')}
                    value={slide.overlayIntensity}
                    min={0}
                    max={92}
                    onChange={(overlayIntensity) => update(index, { overlayIntensity })}
                    hint={t('admin.cms.hero.overlayHint')}
                  />
                  <SelectField
                    id={`hero-slide-focal-${slide.id}`}
                    label={t('admin.cms.field.focal')}
                    value={slide.focal}
                    options={focalOptions}
                    onChange={(next) => update(index, { focal: next as HeroSlideFocal })}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <LocalizedField
                    idPrefix={`hero-slide-cta-${slide.id}`}
                    label={t('admin.cms.field.buttonLabel')}
                    value={cta.label}
                    onChange={(label) => update(index, { primaryCta: { ...cta, label } })}
                  />
                  <TextField
                    id={`hero-slide-ctaurl-${slide.id}`}
                    label={t('admin.cms.field.buttonUrl')}
                    value={cta.url}
                    onChange={(url) => update(index, { primaryCta: { ...cta, url } })}
                    hint={t('admin.cms.hero.destinationHint')}
                    mono
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <LocalizedField
                    idPrefix={`hero-slide-cta2-${slide.id}`}
                    label={t('admin.cms.hero.secondaryCta')}
                    value={secondary.label}
                    onChange={(label) => update(index, { secondaryCta: { ...secondary, label } })}
                  />
                  <TextField
                    id={`hero-slide-cta2url-${slide.id}`}
                    label={t('admin.cms.field.buttonUrl')}
                    value={secondary.url}
                    onChange={(url) => update(index, { secondaryCta: { ...secondary, url } })}
                    hint={t('admin.cms.hero.destinationHint')}
                    mono
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <DateTimeField
                    id={`hero-slide-start-${slide.id}`}
                    label={t('admin.cms.field.startsAt')}
                    value={slide.startsAt}
                    onChange={(startsAt) => update(index, { startsAt })}
                    hint={t('admin.cms.hero.scheduleHint')}
                  />
                  <DateTimeField
                    id={`hero-slide-end-${slide.id}`}
                    label={t('admin.cms.field.endsAt')}
                    value={slide.endsAt}
                    onChange={(endsAt) => update(index, { endsAt })}
                    hint={t('admin.cms.hero.scheduleHint')}
                    error={windowError ? t('admin.cms.hero.errorWindow') : undefined}
                  />
                </div>
              </ItemShell>
            );
          })
        )}
      </Section>
    </div>
  );
}
