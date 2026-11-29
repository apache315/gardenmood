import { extractSpotify, extractYouTubeId, isPublicHostname, isValidUrl } from './links';
import { decodeEntities, parseOgTags } from './og';
import type { Category, UnfurlResult } from './types';

export class UnfurlError extends Error {
  constructor(
    readonly code: 'invalid-url' | 'private-host',
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'UnfurlError';
  }
}

const MAX_URL_LENGTH = 2048;
// Letterboxd puts its JSON-LD (poster, director) ~300KB into a ~320KB page, so the cap must reach it.
const MAX_BODY_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const TITLE_MAX = 300;
const SUBTITLE_MAX = 300;
const EXTRA_MAX = 200;
const DESCRIPTION_CHARS = 130;
const USER_AGENT = 'Mozilla/5.0 (compatible; GardenMoodBot/1.0)';
const FILM_HINT = /trailer|cinema|film|movie|scene/i;
const SPOTIFY_TYPE_LABEL = { track: 'Brano', album: 'Album', playlist: 'Playlist', episode: 'Episodio' } as const;

// ---- text helpers (all output is untrusted raw text: callers must escape) ----

/** Collapses whitespace and cuts to `max` code points (never splits an emoji). */
function clean(text: string | undefined, max: number): string {
  if (!text) return '';
  const collapsed = text.slice(0, max * 4).replace(/\s+/g, ' ').trim();
  const points = Array.from(collapsed);
  return points.length > max ? points.slice(0, max).join('').trimEnd() : collapsed;
}

function quoteDescription(description: string | undefined): string {
  const text = clean(description, 1000);
  if (!text) return '';
  const points = Array.from(text);
  const cut = points.length > DESCRIPTION_CHARS;
  const body = cut ? points.slice(0, DESCRIPTION_CHARS).join('').trimEnd() : text;
  return clean(`“${body}${cut ? '…' : ''}”`, EXTRA_MAX);
}

const bareDomain = (hostname: string): string => hostname.replace(/^www\./i, '');

/** <title> text: regex only locates the tags (linear), indexOf finds the ends. */
function extractTitleTag(html: string): string {
  const open = /<title[\s>]/i.exec(html);
  if (!open) return '';
  const contentStart = html.indexOf('>', open.index);
  if (contentStart === -1) return '';
  const closeRe = /<\/title/i;
  const rest = html.slice(contentStart + 1, contentStart + 1 + TITLE_MAX * 8);
  const close = closeRe.exec(rest);
  const raw = close ? rest.slice(0, close.index) : rest;
  return clean(decodeEntities(raw), TITLE_MAX);
}

// ---- structured data (schema.org JSON-LD): films and books -------------------------
//
// Letterboxd, Goodreads and many bookshops describe the page as a Movie or Book in
// JSON-LD, with the real poster/cover. Everything here is bounded: at most
// LD_BLOCKS_MAX blocks of LD_BLOCK_MAX_CHARS each, found with indexOf (no regex
// backtracking), and a shallow walk over at most LD_NODES_MAX nodes.

const LD_BLOCKS_MAX = 5;
const LD_BLOCK_MAX_CHARS = 64 * 1024;
const LD_NODES_MAX = 50;
const LD_NAMES_MAX = 3;

interface Entity {
  category: 'film' | 'libri';
  name: string;
  people: string[];
  image: string;
  year: string;
}

/** Drops one block comment at each end of the text (Letterboxd wraps its JSON in CDATA comments). */
function stripEdgeComments(text: string): string {
  let t = text.trim();
  if (t.startsWith('/*')) {
    const end = t.indexOf('*/');
    if (end === -1) return '';
    t = t.slice(end + 2).trim();
  }
  if (t.endsWith('*/')) {
    const start = t.lastIndexOf('/*');
    if (start !== -1) t = t.slice(0, start).trim();
  }
  return t;
}

function readLdBlocks(html: string): unknown[] {
  const lower = html.toLowerCase();
  const blocks: unknown[] = [];
  let from = 0;
  while (blocks.length < LD_BLOCKS_MAX) {
    const open = lower.indexOf('<script', from);
    if (open === -1) break;
    const tagEnd = lower.indexOf('>', open);
    if (tagEnd === -1) break;
    const close = lower.indexOf('</script', tagEnd);
    if (close === -1) break; // no closing tag anywhere after: nothing more to find
    from = close + 8;
    const tag = lower.slice(open, Math.min(tagEnd, open + 300));
    if (!/application\/ld\+json/.test(tag)) continue;
    const content = html.slice(tagEnd + 1, close);
    if (content.length > LD_BLOCK_MAX_CHARS) continue;
    try {
      blocks.push(JSON.parse(stripEdgeComments(content)));
    } catch {
      /* not valid JSON: ignore this block */
    }
  }
  return blocks;
}

function typesOf(node: Record<string, unknown>): string[] {
  const t = node['@type'];
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string');
}

function findEntityNode(blocks: unknown[]): { node: Record<string, unknown>; category: 'film' | 'libri' } | null {
  const queue: unknown[] = [...blocks];
  let seen = 0;
  while (queue.length && seen < LD_NODES_MAX) {
    const item = queue.shift();
    seen++;
    if (Array.isArray(item)) {
      queue.push(...item);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const node = item as Record<string, unknown>;
    const types = typesOf(node);
    if (types.includes('Movie')) return { node, category: 'film' };
    if (types.includes('Book')) return { node, category: 'libri' };
    if (Array.isArray(node['@graph'])) queue.push(...(node['@graph'] as unknown[]));
  }
  return null;
}

function namesOf(value: unknown): string[] {
  const out: string[] = [];
  const visit = (v: unknown) => {
    if (out.length >= LD_NAMES_MAX) return;
    if (typeof v === 'string') {
      const name = clean(v, 80);
      if (name) out.push(name);
    } else if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === 'object') visit((v as Record<string, unknown>).name);
  };
  visit(value);
  return out;
}

function firstImage(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(firstImage).find(Boolean) ?? '';
  if (value && typeof value === 'object') return firstImage((value as Record<string, unknown>).url);
  return '';
}

function readEntity(html: string, ogTitle: string | undefined): Entity | null {
  const found = findEntityNode(readLdBlocks(html));
  if (!found) return null;
  const { node, category } = found;
  const name = clean(typeof node.name === 'string' ? node.name : '', TITLE_MAX);
  if (!name) return null;
  const date = typeof node.datePublished === 'string' ? node.datePublished : typeof node.dateCreated === 'string' ? node.dateCreated : '';
  const year = /^(\d{4})/.exec(date)?.[1] ?? /\((\d{4})\)\s*$/.exec(ogTitle ?? '')?.[1] ?? '';
  return {
    category,
    name,
    people: namesOf(category === 'film' ? node.director : node.author),
    image: firstImage(node.image),
    year,
  };
}

/** https only, resolved against the page, bounded: anything else is not used. */
function httpsImage(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  try {
    const resolved = new URL(raw, base);
    return resolved.protocol === 'https:' && resolved.href.length <= MAX_URL_LENGTH ? resolved.href : null;
  } catch {
    return null;
  }
}

// ---- bounded network helpers -------------------------------------------------

/** Reads at most `cap` bytes, then cancels the stream. Decodes as UTF-8. */
async function readCapped(res: Response, cap: number, signal: AbortSignal): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < cap) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw signal.reason;
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    if (total >= cap) await reader.cancel().catch(() => {});
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  const bytes = new Uint8Array(Math.min(total, cap));
  let offset = 0;
  for (const chunk of chunks) {
    const room = bytes.length - offset;
    if (room <= 0) break;
    bytes.set(chunk.subarray(0, room), offset);
    offset += Math.min(chunk.byteLength, room);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** oEmbed from a FIXED host: redirects are never followed, any failure yields null. */
async function fetchOembed(
  endpoint: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetchFn(endpoint, {
      redirect: 'manual',
      credentials: 'omit',
      signal,
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (res.status !== 200) {
      void res.body?.cancel().catch(() => {});
      return null;
    }
    const data: unknown = JSON.parse(await readCapped(res, MAX_BODY_BYTES, signal));
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

// ---- per-kind builders ---------------------------------------------------------

async function unfurlSpotify(
  link: NonNullable<ReturnType<typeof extractSpotify>>,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<UnfurlResult> {
  const oembed = await fetchOembed(
    `https://open.spotify.com/oembed?url=${encodeURIComponent(link.cleanUrl)}`,
    fetchFn,
    signal,
  );
  const thumb = str(oembed?.thumbnail_url);
  return {
    kind: 'spotify',
    suggestedCategory: 'musica',
    title: clean(str(oembed?.title), TITLE_MAX),
    subtitle: `Spotify · ${SPOTIFY_TYPE_LABEL[link.type]}`,
    extra: '',
    imageUrl: thumb.startsWith('https://') ? thumb : null,
    spotifyEmbedUrl: link.embedUrl,
    youtubeId: null,
    domain: 'open.spotify.com',
  };
}

async function unfurlYouTube(
  id: string,
  originalUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<UnfurlResult> {
  const canonical = `https://www.youtube.com/watch?v=${id}`;
  const oembed = await fetchOembed(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`,
    fetchFn,
    signal,
  );
  const title = clean(str(oembed?.title), TITLE_MAX);
  const category: Category = FILM_HINT.test(originalUrl) || FILM_HINT.test(title) ? 'film' : 'musica';
  return {
    kind: 'youtube',
    suggestedCategory: category,
    title,
    subtitle: clean(str(oembed?.author_name), SUBTITLE_MAX),
    extra: '',
    imageUrl: `https://img.youtube.com/vi/${id}/hqdefault.jpg`,
    spotifyEmbedUrl: null,
    youtubeId: id,
    domain: 'youtube.com',
  };
}

// ---- generic page fetch ----------------------------------------------------------
//
// SSRF notes (this fetches user-supplied URLs from the server):
//  - Redirects are followed manually, at most MAX_REDIRECTS, and EVERY hop is
//    validated with isValidUrl + isPublicHostname BEFORE it is requested.
//  - One AbortSignal deadline covers all hops and the body read.
//  - ACCEPTED RISK: isPublicHostname only inspects the hostname STRING, so any
//    public DNS name that resolves to a private, loopback or link-local address
//    (DNS rebinding, but also plain names like 127.0.0.1.nip.io) is NOT blocked
//    and could reach services listening on the function's own host. The risk is
//    "blind": only the og/title fields of an HTML answer are returned. It is
//    accepted because the endpoint is only usable by the authenticated owner.

const isRedirect = (status: number) => [301, 302, 303, 307, 308].includes(status);

function isAllowedTarget(url: string): boolean {
  return isValidUrl(url) && isPublicHostname(new URL(url).hostname);
}

async function fetchPage(
  startUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<{ html: string; finalUrl: string } | null> {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchFn(current, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    });

    if (isRedirect(res.status)) {
      void res.body?.cancel().catch(() => {});
      const location = res.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) return null;
      let next: string;
      try {
        next = new URL(location, current).toString();
      } catch {
        return null;
      }
      if (!isAllowedTarget(next)) return null;
      current = next;
      continue;
    }

    const type = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!res.ok || !(type.includes('text/html') || type.includes('application/xhtml+xml'))) {
      void res.body?.cancel().catch(() => {});
      return null;
    }
    return { html: await readCapped(res, MAX_BODY_BYTES, signal), finalUrl: current };
  }
  return null;
}

function emptyArticle(domain: string): UnfurlResult {
  return {
    kind: 'article',
    suggestedCategory: 'articoli',
    title: '',
    subtitle: '',
    extra: '',
    imageUrl: null,
    spotifyEmbedUrl: null,
    youtubeId: null,
    domain,
  };
}

async function unfurlArticle(url: URL, fetchFn: typeof fetch, signal: AbortSignal): Promise<UnfurlResult> {
  const degraded = emptyArticle(bareDomain(url.hostname));
  let page: Awaited<ReturnType<typeof fetchPage>>;
  try {
    page = await fetchPage(url.toString(), fetchFn, signal);
  } catch {
    return degraded;
  }
  if (!page) return degraded;

  const og = parseOgTags(page.html);
  const domain = bareDomain(new URL(page.finalUrl).hostname);

  const entity = readEntity(page.html, og.title);
  if (entity) {
    const subtitle =
      entity.category === 'film'
        ? [entity.people.join(', '), entity.year].filter(Boolean).join(' · ')
        : entity.people.join(', ');
    return {
      kind: 'article',
      suggestedCategory: entity.category,
      title: entity.name,
      subtitle: clean(subtitle, SUBTITLE_MAX),
      extra: '',
      imageUrl: httpsImage(entity.image, page.finalUrl) ?? httpsImage(og.image, page.finalUrl),
      spotifyEmbedUrl: null,
      youtubeId: null,
      domain,
    };
  }

  const imageUrl = httpsImage(og.image, page.finalUrl);

  return {
    kind: 'article',
    suggestedCategory: 'articoli',
    title: clean(og.title, TITLE_MAX) || extractTitleTag(page.html),
    subtitle: clean(og.siteName, SUBTITLE_MAX) || domain,
    extra: quoteDescription(og.description),
    imageUrl,
    spotifyEmbedUrl: null,
    youtubeId: null,
    domain,
  };
}

// ---- public API --------------------------------------------------------------------

/**
 * Builds a post pre-fill from a pasted link. Throws UnfurlError only for an
 * invalid URL or a private host; network and parse problems degrade to a result
 * with empty strings and a correct `domain`.
 */
export async function unfurl(url: string, fetchFn: typeof fetch = fetch, timeoutMs = 5000): Promise<UnfurlResult> {
  if (url.length > MAX_URL_LENGTH || !isValidUrl(url)) throw new UnfurlError('invalid-url');
  const parsed = new URL(url.trim());
  if (!isPublicHostname(parsed.hostname)) throw new UnfurlError('private-host');

  const signal = AbortSignal.timeout(timeoutMs);

  const spotify = extractSpotify(parsed.href);
  if (spotify) return unfurlSpotify(spotify, fetchFn, signal);

  const youtubeId = extractYouTubeId(parsed.href);
  if (youtubeId) return unfurlYouTube(youtubeId, parsed.href, fetchFn, signal);

  return unfurlArticle(parsed, fetchFn, signal);
}
