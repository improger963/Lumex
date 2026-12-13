/** Stable request serialization shared by operation receipts and retry identities. */
export function canonicalFingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalFingerprint).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalFingerprint(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Persist only this digest, never the serialized customer or pricing payload. */
export async function requestDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalFingerprint(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
