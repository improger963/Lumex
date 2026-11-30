import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lumex: {
          white: '#FAFAF8',
          sand: '#F4F1EC',
          mist: '#E8E4DD',
          graphite: '#1F1F1D',
          stone: '#6B6B66',
          silver: '#A8A8A2',
          amber: '#E8A33D',
          'amber-hover': '#D4902E',
          'amber-soft': '#FBEFD9',
          success: '#4A9B6E',
          warning: '#D97706',
          error: '#C4453A',
          info: '#3B7EA1',
        },
      },
      fontFamily: {
        heading: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        sans: ['Inter', 'Noto Sans Armenian', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      fontSize: {
        eyebrow: ['0.75rem', { lineHeight: '1.4', letterSpacing: '0.12em', fontWeight: '500' }],
        caption: ['0.8125rem', { lineHeight: '1.5', fontWeight: '500' }],
        small: ['0.875rem', { lineHeight: '1.55', fontWeight: '400' }],
        body: ['1rem', { lineHeight: '1.65', fontWeight: '400' }],
        lead: ['1.125rem', { lineHeight: '1.6', fontWeight: '400' }],
        h3: ['1.5rem', { lineHeight: '1.3', letterSpacing: '-0.01em', fontWeight: '600' }],
        h2: ['2.25rem', { lineHeight: '1.2', letterSpacing: '-0.02em', fontWeight: '700' }],
        h1: ['3rem', { lineHeight: '1.1', letterSpacing: '-0.02em', fontWeight: '700' }],
        display: ['4.5rem', { lineHeight: '1.05', letterSpacing: '-0.03em', fontWeight: '800' }],
        'display-xl': ['6rem', { lineHeight: '1.0', letterSpacing: '-0.03em', fontWeight: '800' }],
        price: ['1.125rem', { lineHeight: '1.3', fontWeight: '500' }],
        'price-lg': ['1.5rem', { lineHeight: '1.2', fontWeight: '500' }],
      },
      borderRadius: {
        sm: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        '2xl': '32px',
        pill: '999px',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(31,31,29,0.04)',
        card: '0 4px 16px rgba(31,31,29,0.06), 0 1px 2px rgba(31,31,29,0.04)',
        hover: '0 12px 32px rgba(31,31,29,0.10), 0 2px 4px rgba(31,31,29,0.04)',
        float: '0 24px 48px rgba(31,31,29,0.12)',
        'card-highlight': 'inset 0 1px 0 rgba(255,255,255,0.5)',
      },
      backgroundImage: {
        'lumex-white-grad': 'linear-gradient(180deg, #FAFAF8 0%, #F4F1EC 100%)',
        'lumex-dark-grad': 'linear-gradient(180deg, #1F1F1D 0%, #2A2A26 100%)',
        'lumex-amber-grad': 'linear-gradient(180deg, #E8A33D 0%, #D4902E 100%)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
