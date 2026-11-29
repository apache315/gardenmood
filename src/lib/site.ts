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
 * PUBLIC_SITE_URL wins; otherwise the request origin (always absolute).
 */
export function siteUrl(requestOrigin: string): string {
  return (readEnv('PUBLIC_SITE_URL') || requestOrigin).replace(/\/+$/, '');
}
