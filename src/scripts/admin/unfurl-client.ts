// Calls GET /api/unfurl with the owner's token and a hard client-side timeout.
// Every failure collapses into one of three outcomes the composer can show.

import type { Category, UnfurlResult } from '../../lib/types';

export type UnfurlOutcome =
  | { ok: true; result: UnfurlResult }
  | { ok: false; reason: 'unauthorized' | 'invalid' | 'unavailable' };

const DEFAULT_TIMEOUT_MS = 6000;
const CATEGORIES: readonly Category[] = ['musica', 'film', 'arte', 'articoli', 'pensieri', 'libri'];

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' && v ? v : null);

// The response is still external data: keep only well-typed fields.
function parse(body: unknown): UnfurlResult | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const kind = b.kind === 'spotify' || b.kind === 'youtube' || b.kind === 'article' ? b.kind : null;
  if (!kind) return null;
  return {
    kind,
    suggestedCategory: CATEGORIES.includes(b.suggestedCategory as Category) ? (b.suggestedCategory as Category) : 'articoli',
    title: str(b.title),
    subtitle: str(b.subtitle),
    extra: str(b.extra),
    imageUrl: strOrNull(b.imageUrl),
    spotifyEmbedUrl: strOrNull(b.spotifyEmbedUrl),
    youtubeId: strOrNull(b.youtubeId),
    domain: str(b.domain),
  };
}

export async function fetchUnfurl(url: string, token: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<UnfurlOutcome> {
  const controller = new AbortController();
  // A plain timer (not AbortSignal.timeout) so tests can drive it with a fake clock.
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`/api/unfurl?url=${encodeURIComponent(url)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (response.status === 401) return { ok: false, reason: 'unauthorized' };
    if (response.status === 400) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      const invalid = body?.error === 'private-host' || body?.error === 'invalid-url';
      return { ok: false, reason: invalid ? 'invalid' : 'unavailable' };
    }
    if (!response.ok) return { ok: false, reason: 'unavailable' };
    const result = parse(await response.json());
    return result ? { ok: true, result } : { ok: false, reason: 'unavailable' };
  } catch {
    return { ok: false, reason: 'unavailable' };
  } finally {
    window.clearTimeout(timer);
  }
}
