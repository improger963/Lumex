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
        display: ['3.5rem', { lineHeight: '4rem', letterSpacing: '-0.02em', fontWeight: '700' }],
        h1: ['2.5rem', { lineHeight: '3rem', letterSpacing: '-0.02em', fontWeight: '700' }],
        h2: ['2rem', { lineHeight: '2.5rem', letterSpacing: '-0.02em', fontWeight: '700' }],
        h3: ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.02em', fontWeight: '600' }],
        body: ['1rem', { lineHeight: '1.6' }],
        small: ['0.875rem', { lineHeight: '1.5' }],
        caption: ['0.75rem', { lineHeight: '1.4' }],
      },
      borderRadius: {
        sm: '8px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        pill: '999px',
      },
      boxShadow: {
        soft: '0 1px 2px rgba(31,31,29,0.04)',
        card: '0 4px 16px rgba(31,31,29,0.06)',
        hover: '0 8px 24px rgba(31,31,29,0.08)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
