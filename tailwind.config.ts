import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: 'var(--obsidian-950)',
          900: 'var(--obsidian-900)',
          800: 'var(--obsidian-800)',
          700: 'var(--obsidian-700)',
        },
        alabaster: {
          50: 'var(--alabaster-50)',
          100: 'var(--alabaster-100)',
          200: 'var(--alabaster-200)',
          300: 'var(--alabaster-300)',
        },
        emerald: {
          700: 'var(--emerald-700)',
          600: 'var(--emerald-600)',
          500: 'var(--emerald-500)',
          100: 'var(--emerald-100)',
          50: 'var(--emerald-50)',
        },
        'accent-brass': 'var(--accent-brass)',
        'accent-brass-soft': 'var(--accent-brass-soft)',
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
          white: 'var(--alabaster-50)',
          sand: 'var(--alabaster-100)',
          mist: 'var(--alabaster-200)',
          graphite: 'var(--obsidian-950)',
          stone: 'var(--ink-muted)',
          silver: 'var(--ink-subtle)',
          mint: 'var(--emerald-600)',
          'mint-hover': 'var(--emerald-700)',
          'mint-soft': 'var(--emerald-100)',
          'mint-deep': 'var(--emerald-700)',
          brass: 'var(--accent-brass)',
          success: 'var(--status-success)',
          'success-text': 'var(--emerald-700)',
          warning: 'var(--status-warning)',
          'warning-text': 'var(--status-warning)',
          error: 'var(--status-danger)',
          'error-text': 'var(--status-danger)',
          info: 'var(--status-info)',
          'info-text': 'var(--status-info)',
        },
      },
      fontFamily: {
        serif: ['Cormorant Garamond', 'Noto Serif Armenian', 'Georgia', 'serif'],
        heading: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        sans: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        mono: ['JetBrains Mono', 'Noto Sans Armenian', 'monospace'],
      },
      fontSize: {
        overline: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.14em', fontWeight: '600' }],
        eyebrow: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.14em', fontWeight: '600' }],
        caption: ['0.8125rem', { lineHeight: '1.45', fontWeight: '500' }],
        small: ['0.875rem', { lineHeight: '1.5', fontWeight: '400' }],
        body: ['1rem', { lineHeight: '1.6', fontWeight: '400' }],
        lead: ['1.125rem', { lineHeight: '1.6', fontWeight: '400' }],
        h4: ['1.25rem', { lineHeight: '1.32', letterSpacing: '-0.01em', fontWeight: '600' }],
        h3: ['1.75rem', { lineHeight: '1.22', letterSpacing: '-0.015em', fontWeight: '500' }],
        h2: ['2.5rem', { lineHeight: '1.12', letterSpacing: '-0.02em', fontWeight: '500' }],
        h1: ['3.5rem', { lineHeight: '1.05', letterSpacing: '-0.02em', fontWeight: '500' }],
        display: ['4rem', { lineHeight: '1.05', letterSpacing: '-0.02em', fontWeight: '500' }],
        'display-xl': ['4.5rem', { lineHeight: '1.05', letterSpacing: '-0.02em', fontWeight: '500' }],
        price: ['1.125rem', { lineHeight: '1.25', fontWeight: '600' }],
        'price-lg': ['1.5rem', { lineHeight: '1.2', fontWeight: '600' }],
      },
      borderRadius: {
        xs: '2px',
        sm: '6px',
        md: '6px',
        lg: '14px',
      },
      boxShadow: {
        '1': 'var(--shadow-level-1)',
        '2': 'var(--shadow-level-2)',
        '3': 'var(--shadow-level-3)',
        soft: 'var(--shadow-level-1)',
        card: 'var(--shadow-level-2)',
        hover: 'var(--shadow-level-2)',
        float: 'var(--shadow-level-3)',
      },
      backgroundImage: {
        'lumex-dark-grad': 'radial-gradient(circle at 80% 20%, rgba(42, 116, 85, 0.22) 0%, rgba(10, 14, 13, 0) 55%), linear-gradient(160deg, var(--obsidian-950) 0%, var(--obsidian-900) 65%, var(--obsidian-950) 100%)',
        'lumex-emerald-glow': 'radial-gradient(circle at 75% 35%, rgba(42, 116, 85, 0.26) 0%, rgba(10, 14, 13, 0) 58%)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
