import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    screens: {
      sm: '480px',
      md: '768px',
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
    },
    extend: {
      colors: {
        'bg-page': 'var(--bg-page)',
        surface: {
          DEFAULT: 'var(--surface)',
          muted: 'var(--surface-muted)',
        },
        'border-subtle': 'var(--border-subtle)',
        'border-strong': 'var(--border-strong)',
        obsidian: {
          900: 'var(--obsidian-900)',
          800: 'var(--obsidian-800)',
          700: 'var(--obsidian-700)',
        },
        emerald: {
          900: 'var(--emerald-900)',
          800: 'var(--emerald-800)',
          700: 'var(--emerald-700)',
          600: 'var(--emerald-600)',
          500: 'var(--emerald-500)',
          400: 'var(--emerald-400)',
          300: 'var(--emerald-300)',
          200: 'var(--emerald-200)',
          100: 'var(--emerald-100)',
          50: 'var(--emerald-50)',
        },
        ink: {
          DEFAULT: 'var(--ink)',
          muted: 'var(--ink-muted)',
          subtle: 'var(--ink-subtle)',
        },
        status: {
          success: 'var(--status-success)',
          warning: 'var(--status-warning)',
          danger: 'var(--status-danger)',
          info: 'var(--status-info)',
        },
        lumex: {
          white: 'var(--surface)',
          sand: 'var(--surface-muted)',
          mist: 'var(--border-subtle)',
          graphite: 'var(--ink)',
          stone: 'var(--ink-muted)',
          silver: 'var(--ink-subtle)',
          mint: 'var(--emerald-600)',
          'mint-hover': 'var(--emerald-700)',
          'mint-soft': 'var(--emerald-100)',
          'mint-deep': 'var(--emerald-800)',
          success: 'var(--status-success)',
          'success-text': 'var(--emerald-800)',
          warning: 'var(--status-warning)',
          'warning-text': '#8A530B',
          error: 'var(--status-danger)',
          'error-text': '#A82828',
          info: 'var(--status-info)',
          'info-text': '#1D4ED8',
        },
      },
      fontFamily: {
        heading: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        sans: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        mono: ['JetBrains Mono', 'Noto Sans Armenian', 'monospace'],
      },
      fontSize: {
        micro: ['0.6875rem', { lineHeight: '1.35', letterSpacing: '0.01em' }],
        overline: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.08em', fontWeight: '600' }],
        eyebrow: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.08em', fontWeight: '600' }],
        caption: ['0.8125rem', { lineHeight: '1.45', fontWeight: '500' }],
        small: ['0.875rem', { lineHeight: '1.5', fontWeight: '500' }],
        body: ['0.9375rem', { lineHeight: '1.6', fontWeight: '400' }],
        lead: ['1.0625rem', { lineHeight: '1.6', fontWeight: '400' }],
        h4: ['1.125rem', { lineHeight: '1.35', letterSpacing: '-0.01em', fontWeight: '700' }],
        h3: ['clamp(1.25rem, 1.5vw, 1.5rem)', { lineHeight: '1.25', letterSpacing: '-0.02em', fontWeight: '700' }],
        h2: ['clamp(1.75rem, 2.4vw, 2.25rem)', { lineHeight: '1.15', letterSpacing: '-0.02em', fontWeight: '700' }],
        h1: ['clamp(2rem, 3.2vw, 3.25rem)', { lineHeight: '1.08', letterSpacing: '-0.02em', fontWeight: '800' }],
        display: ['clamp(2.125rem, 3.5vw, 3.5rem)', { lineHeight: '1.08', letterSpacing: '-0.02em', fontWeight: '800' }],
        price: ['1.0625rem', { lineHeight: '1.25', letterSpacing: '-0.01em', fontWeight: '700' }],
        'price-lg': ['1.5rem', { lineHeight: '1.2', letterSpacing: '-0.015em', fontWeight: '800' }],
        metric: ['clamp(1.125rem, 2.2vw, 1.625rem)', { lineHeight: '1.12', letterSpacing: '-0.02em', fontWeight: '800' }],
      },
      borderRadius: {
        control: '12px',
        card: '20px',
        hero: '28px',
        pill: '9999px',
        sm: '12px',
        md: '12px',
        lg: '20px',
        xl: '28px',
      },
      boxShadow: {
        '1': 'var(--shadow-level-1)',
        '2': 'var(--shadow-level-2)',
        '3': 'var(--shadow-level-3)',
        soft: 'var(--shadow-level-1)',
        card: 'var(--shadow-level-2)',
        hover: 'var(--shadow-level-2)',
        float: 'var(--shadow-level-3)',
        edge: '2px 0 6px -2px rgba(12, 18, 16, 0.08)',
      },
      backgroundImage: {
        'lumex-hero-soft':
          'radial-gradient(60% 70% at 78% 35%, rgba(31, 157, 107, 0.14) 0%, rgba(31, 157, 107, 0) 70%), linear-gradient(135deg, #FFFFFF 0%, #F1F8F4 55%, #E8F6EF 100%)',
        'lumex-dark-cta':
          'radial-gradient(50% 80% at 85% 20%, rgba(43, 184, 126, 0.22) 0%, rgba(14, 21, 18, 0) 65%), linear-gradient(145deg, #0E1512 0%, #16221D 100%)',
        'lumex-emerald-glow':
          'radial-gradient(circle at 75% 25%, rgba(31, 157, 107, 0.12) 0%, rgba(247, 248, 246, 0) 60%)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
