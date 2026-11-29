import { readEnv } from './env';

// Owner-editable texts. Leave `instagram` empty to hide every IG link.
export const SITE = {
  name: 'GardenMood',
  manifesto: 'Cose che mi hanno cambiato la settimana. Niente algoritmo.',
  instagram: '',
};

/** `https://instagram.com/<handle>`, or null when no handle is set. */
export function instagramUrl(): string | null {
  const handle = SITE.instagram.trim().replace(/^@/, '');
  return handle ? `https://instagram.com/${encodeURIComponent(handle)}` : null;
}

/**
 * Absolute origin for canonical and OG URLs, never with a trailing slash.
 * The configured value wins only if it is an http(s) URL; otherwise the
 * request origin (always absolute) is used.
 */
export function resolveSiteUrl(configured: string | undefined, requestOrigin: string): string {
  const value = configured?.trim() ?? '';
  return (/^https?:\/\//i.test(value) ? value : requestOrigin).replace(/\/+$/, '');
}

export function siteUrl(requestOrigin: string): string {
  return resolveSiteUrl(readEnv('PUBLIC_SITE_URL'), requestOrigin);
}
