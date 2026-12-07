export const CHART_COLORS = {
  emerald600: '#1F9D6B',
  emerald700: '#178358',
  emerald100: '#CFEDDF',
  obsidian900: '#0E1512',
  borderSubtle: '#E4E9E5',
  inkMuted: '#5B6762',
  surface: '#FFFFFF',
} as const;

/** Shared recharts Tooltip styling, kept token-based in the allowlisted chart theme module. */
export const CHART_TOOLTIP_STYLE = {
  backgroundColor: CHART_COLORS.surface,
  borderColor: CHART_COLORS.borderSubtle,
  borderRadius: 'var(--radius-control)',
};
