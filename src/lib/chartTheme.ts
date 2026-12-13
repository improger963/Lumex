export const CHART_COLORS = {
  lime400: '#A3E635',
  lime500: '#84CC16',
  lime600: '#65A30D',
  lime100: '#ECFCCB',
  graphite900: '#18181B',
  borderSubtle: '#E4E4E7',
  inkMuted: '#71717A',
  surface: '#FFFFFF',
} as const;

/** Shared recharts Tooltip styling, kept token-based in the allowlisted chart theme module. */
export const CHART_TOOLTIP_STYLE = {
  backgroundColor: CHART_COLORS.surface,
  borderColor: CHART_COLORS.borderSubtle,
  borderRadius: 'var(--radius-control)',
};
