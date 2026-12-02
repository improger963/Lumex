import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lumex: {
          white: '#FAF9F5',
          sand: '#F1EFE7',
          mist: '#E2DED4',
          graphite: '#121210',
          stone: '#595952',
          silver: '#8E8E85',
          mint: '#5B9E62',
          'mint-hover': '#48864E',
          'mint-soft': '#E3EFE4',
          'mint-deep': '#24592B',
          brass: '#A68B55',
          success: '#337D53',
          'success-text': '#1F5436',
          warning: '#B86A11',
          'warning-text': '#7C4306',
          error: '#B3382D',
          'error-text': '#83241B',
          info: '#2E6A87',
          'info-text': '#1E4B63',
        },
      },
      fontFamily: {
        serif: ['Cormorant Garamond', 'Noto Serif Armenian', 'Georgia', 'serif'],
        heading: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        sans: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      fontSize: {
        overline: ['0.6875rem', { lineHeight: '1.4', letterSpacing: '0.18em', fontWeight: '600' }],
        eyebrow: ['0.6875rem', { lineHeight: '1.4', letterSpacing: '0.18em', fontWeight: '600' }],
        caption: ['0.8125rem', { lineHeight: '1.5', fontWeight: '500' }],
        small: ['0.875rem', { lineHeight: '1.55', fontWeight: '400' }],
        body: ['1rem', { lineHeight: '1.65', fontWeight: '400' }],
        lead: ['1.125rem', { lineHeight: '1.65', fontWeight: '400' }],
        h4: ['1.125rem', { lineHeight: '1.35', letterSpacing: '-0.01em', fontWeight: '600' }],
        h3: ['1.5rem', { lineHeight: '1.28', letterSpacing: '-0.015em', fontWeight: '600' }],
        h2: ['2.25rem', { lineHeight: '1.16', letterSpacing: '-0.02em', fontWeight: '600' }],
        h1: ['3.25rem', { lineHeight: '1.08', letterSpacing: '-0.025em', fontWeight: '600' }],
        display: ['4.5rem', { lineHeight: '1.02', letterSpacing: '-0.03em', fontWeight: '600' }],
        'display-xl': ['5.75rem', { lineHeight: '0.98', letterSpacing: '-0.03em', fontWeight: '600' }],
        price: ['1.125rem', { lineHeight: '1.3', fontWeight: '600' }],
        'price-lg': ['1.5rem', { lineHeight: '1.2', fontWeight: '600' }],
      },
      borderRadius: {
        sm: '6px',
        md: '10px',
        lg: '14px',
        xl: '20px',
        '2xl': '28px',
        pill: '999px',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(18,18,16,0.04)',
        card: '0 8px 24px -6px rgba(18,18,16,0.07), 0 1px 3px rgba(18,18,16,0.04)',
        hover: '0 20px 44px -10px rgba(18,18,16,0.14), 0 2px 6px rgba(18,18,16,0.05)',
        float: '0 20px 44px -10px rgba(18,18,16,0.14), 0 2px 6px rgba(18,18,16,0.05)',
        'card-highlight': 'inset 0 1px 0 rgba(255,255,255,0.8)',
      },
      backgroundImage: {
        'lumex-white-grad': 'linear-gradient(180deg, #FAF9F5 0%, #F1EFE7 100%)',
        'lumex-dark-grad': 'linear-gradient(145deg, #121210 0%, #1C201B 62%, #111310 100%)',
        'lumex-mint-grad': 'linear-gradient(135deg, #62A469 0%, #48864E 100%)',
        'lumex-mint-soft-grad': 'linear-gradient(180deg, #EBF3EB 0%, #E0EDE1 100%)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
