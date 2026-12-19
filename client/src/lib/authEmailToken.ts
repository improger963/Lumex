/**
 * Reads the one-time token out of an authentication email link.
 *
 * Laravel's ResetPasswordNotification / VerifyEmailNotification carry the token
 * in the URL FRAGMENT (`/reset-password#token=…`): browsers never send a
 * fragment to the server, so the token cannot end up in nginx or Laravel
 * request logs, and it survives a browser refresh instead of being stripped.
 *
 * Links that were already delivered before the fragment switch used `?token=`,
 * so the query string is kept as a fallback.
 */
export function readEmailToken(search: string, hash: string): string {
  const fromFragment = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  if (fromFragment) return fromFragment;

  return new URLSearchParams(search).get('token') ?? '';
}
