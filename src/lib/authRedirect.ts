export function getSafeRedirectPath(
  nextParam: string | null,
  fallback = '/account',
): string {
  if (!nextParam) return fallback;
  const trimmed = nextParam.trim();
  if (!trimmed) return fallback;

  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('://')
  ) {
    return trimmed;
  }

  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(trimmed, window.location.origin);
      if (parsed.origin === window.location.origin) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
    } catch {
      return fallback;
    }
  }

  return fallback;
}
