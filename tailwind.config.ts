import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        lumex: {
          white: '#FAF9F6',
          sand: '#F2EFE8',
          mist: '#E3DFD6',
          graphite: '#151513',
          stone: '#5E5E57',
          silver: '#9A9A91',
          mint: '#63A668',
          'mint-hover': '#4F8F54',
          'mint-soft': '#E3EFE4',
          'mint-deep': '#2D6332',
          brass: '#B89B64',
          success: '#3F8E63',
          warning: '#C97214',
          error: '#B83D32',
          info: '#367494',
        },
      },
      fontFamily: {
        serif: ['Cormorant Garamond', 'Noto Serif Armenian', 'Georgia', 'serif'],
        heading: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        sans: ['Manrope', 'Noto Sans Armenian', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      fontSize: {
        eyebrow: ['0.6875rem', { lineHeight: '1.4', letterSpacing: '0.18em', fontWeight: '600' }],
        caption: ['0.8125rem', { lineHeight: '1.5', fontWeight: '500' }],
        small: ['0.875rem', { lineHeight: '1.55', fontWeight: '400' }],
        body: ['1rem', { lineHeight: '1.65', fontWeight: '400' }],
        lead: ['1.125rem', { lineHeight: '1.65', fontWeight: '400' }],
        h3: ['1.5rem', { lineHeight: '1.28', letterSpacing: '-0.015em', fontWeight: '600' }],
        h2: ['2.25rem', { lineHeight: '1.16', letterSpacing: '-0.02em', fontWeight: '600' }],
        h1: ['3.25rem', { lineHeight: '1.08', letterSpacing: '-0.025em', fontWeight: '600' }],
        display: ['4.5rem', { lineHeight: '1.03', letterSpacing: '-0.03em', fontWeight: '600' }],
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
        soft: '0 1px 2px rgba(21,21,19,0.04), inset 0 1px 0 rgba(255,255,255,0.75)',
        card: '0 8px 24px -6px rgba(21,21,19,0.06), 0 1px 3px rgba(21,21,19,0.04)',
        hover: '0 18px 40px -10px rgba(21,21,19,0.12), 0 2px 6px rgba(21,21,19,0.05)',
        float: '0 28px 60px -12px rgba(21,21,19,0.18)',
        'card-highlight': 'inset 0 1px 0 rgba(255,255,255,0.8)',
      },
      backgroundImage: {
        'lumex-white-grad': 'linear-gradient(180deg, #FAF9F6 0%, #F2EFE8 100%)',
        'lumex-dark-grad': 'linear-gradient(145deg, #151513 0%, #1F221E 60%, #141614 100%)',
        'lumex-mint-grad': 'linear-gradient(135deg, #6EB073 0%, #57985C 100%)',
        'lumex-mint-soft-grad': 'linear-gradient(180deg, #EBF3EB 0%, #DFEBDF 100%)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
