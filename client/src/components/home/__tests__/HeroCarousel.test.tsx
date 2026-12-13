import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../lib/i18n';
import type { HeroSlide, HeroSlidesContent } from '../../../services/types';
import { HeroCarousel } from '../HeroCarousel';

function installMatchMedia(reduced: boolean) {
  window.matchMedia = ((query: string) => ({
    matches:
      query === '(prefers-reduced-motion: reduce)'
        ? reduced
        : query === '(min-width: 768px)'
          ? true
          : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

const SLIDES: HeroSlide[] = [
  {
    id: 'slide-1',
    enabled: true,
    order: 1,
    imageUrl: '/media/cat_drills_studio_800.webp',
    heading: { hy: 'Առաջին արշավ', ru: 'Первая кампания' },
    description: { hy: 'Նկարագրություն 1', ru: 'Описание 1' },
    primaryCta: {
      label: { hy: 'Կատալոգ', ru: 'Каталог' },
      url: '/catalog',
    },
    align: 'left',
    textTheme: 'light',
    overlayIntensity: 55,
    focal: 'center',
  },
  {
    id: 'slide-2',
    enabled: true,
    order: 2,
    imageUrl: '/media/cat_grinder_studio_800.webp',
    heading: { hy: 'Երկրորդ արշավ', ru: 'Вторая кампания' },
    description: { hy: 'Նկարագրություն 2', ru: 'Описание 2' },
    primaryCta: {
      label: { hy: 'Զեղչեր', ru: 'Скидки' },
      url: '/catalog?discounted=true',
    },
    align: 'left',
    textTheme: 'light',
    overlayIntensity: 55,
    focal: 'center',
  },
];

const CONFIG: HeroSlidesContent = {
  enabled: true,
  autoplayMs: 4000,
  transition: 'fade',
  slides: SLIDES,
};

function renderCarousel(props: { headingLevel?: 1 | 2 } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>
          <HeroCarousel config={CONFIG} slides={SLIDES} {...props} />
        </MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

describe('HeroCarousel autoplay, pause controls, and reduced motion', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
  });

  it('autoplays across slides and pauses on hover, focus, and explicit pause toggle', () => {
    installMatchMedia(false);
    renderCarousel();

    const slideDots = screen.getAllByRole('button', {
      name: /Slide \d|Սլայդ \d|Слайд \d/i,
    });
    expect(slideDots).toHaveLength(2);
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');

    // Autoplay advances after 4000ms
    act(() => {
      vi.advanceTimersByTime(4050);
    });
    expect(slideDots[1]?.getAttribute('aria-current')).toBe('true');

    // Hovering pauses autoplay
    const section = screen.getByRole('region', {
      name: i18n.t('home.carousel.label'),
    });
    fireEvent.mouseEnter(section);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(slideDots[1]?.getAttribute('aria-current')).toBe('true');

    // Leaving resumes autoplay
    fireEvent.mouseLeave(section);
    act(() => {
      vi.advanceTimersByTime(4050);
    });
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');

    // Focus inside pauses autoplay
    fireEvent.focusIn(slideDots[0]!);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');
    fireEvent.focusOut(section, { relatedTarget: document.body });

    // Explicit pause button toggles aria-pressed and halts rotation
    const pauseBtn = screen.getByRole('button', {
      name: i18n.t('home.carousel.pause'),
    });
    expect(pauseBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(pauseBtn);

    const resumeBtn = screen.getByRole('button', {
      name: i18n.t('home.carousel.resume'),
    });
    expect(resumeBtn.getAttribute('aria-pressed')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');
  });

  it('hoists only the live slide headline to the page h1 on request', () => {
    installMatchMedia(false);
    const { container } = renderCarousel({ headingLevel: 1 });

    // The homepage passes headingLevel=1 so the outline starts at h1; the
    // slides that are aria-hidden must keep the lower level.
    const h1s = container.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(h1s[0]?.textContent).toMatch(/Առաջին արշավ|Первая кампания/);
    expect(container.querySelectorAll('h2')).toHaveLength(1);

    // Autoplay moves the h1 to the next slide without duplicating it.
    act(() => {
      vi.advanceTimersByTime(4050);
    });
    const afterAdvance = container.querySelectorAll('h1');
    expect(afterAdvance).toHaveLength(1);
    expect(afterAdvance[0]?.textContent).toMatch(/Երկրորդ արշավ|Вторая кампания/);
  });

  it('disables autoplay completely when prefers-reduced-motion is enabled', () => {
    installMatchMedia(true);
    renderCarousel();

    const slideDots = screen.getAllByRole('button', {
      name: /Slide \d|Սլայդ \d|Слайд \d/i,
    });
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');
    expect(
      screen.queryByRole('button', { name: i18n.t('home.carousel.pause') }),
    ).toBeNull();

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(slideDots[0]?.getAttribute('aria-current')).toBe('true');
  });
});
