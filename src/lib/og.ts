import type { Post } from './types';

const SITE_TITLE = 'MY FEED // ARCHIVE';
const SITE_DESCRIPTION = 'Cose che hanno suscitato il mio interesse.';
const TITLE_MAX = 60;
const DESCRIPTION_MAX = 155;

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

// Counts code points, not UTF-16 units, so an emoji is never cut in half.
function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const points = Array.from(text);
  return points.length > max ? `${points.slice(0, max - 1).join('').trimEnd()}…` : text;
}

export function postOgMeta(
  post: Post,
  siteUrl: string,
): { title: string; description: string; image: string; url: string } {
  const site = siteUrl.replace(/\/+$/, '');
  const title = collapse(post.title);
  const subtitle = collapse(post.subtitle);
  const note = collapse(post.note);

  return {
    title: title || truncate(note, TITLE_MAX) || subtitle || SITE_TITLE,
    description: truncate(note || subtitle || title || SITE_DESCRIPTION, DESCRIPTION_MAX),
    image: post.imageUrl?.startsWith('https://') ? post.imageUrl : `${site}/og-default.png`,
    url: `${site}/p/${post.slug}`,
  };
}

// --- parseOgTags -----------------------------------------------------------

// Cheap guards: social tags live in <head>, which is tiny. Together with the
// single-pass scanner below, work is linear in min(input, MAX_HTML_LENGTH).
const MAX_HTML_LENGTH = 128 * 1024;
const MAX_ATTRIBUTE_NAME = 64;
const META_START = /<meta(?=[\s/>])/gi;
const HEAD_END = /<\/head\b/i;
const WHITESPACE = /\s/;

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' };

export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot));/gi, (match, hex, dec, named) => {
    if (named) return NAMED_ENTITIES[named.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

type MetaScan = { attrs: Record<string, string> | null; end: number };

/**
 * Scans one `<meta ...>` tag starting right after `<meta`. Single forward pass:
 * every character is consumed once. `<` outside a quoted value aborts the tag
 * (the caller resumes at that `<`); an unterminated quote ends all parsing.
 * Returns `end` = index where scanning should continue, or -1 to stop.
 */
function scanMetaTag(s: string, from: number): MetaScan {
  const attrs: Record<string, string> = {};
  const n = s.length;
  let i = from;
  for (;;) {
    while (i < n && (WHITESPACE.test(s[i]) || s[i] === '/')) i++;
    if (i >= n) return { attrs: null, end: -1 };
    if (s[i] === '>') return { attrs, end: i + 1 };
    if (s[i] === '<') return { attrs: null, end: i };

    const nameStart = i;
    while (i < n && !WHITESPACE.test(s[i]) && !'=></'.includes(s[i])) i++;
    const name = s.slice(nameStart, i).toLowerCase();

    while (i < n && WHITESPACE.test(s[i])) i++;
    let value = '';
    if (s[i] === '=') {
      i++;
      while (i < n && WHITESPACE.test(s[i])) i++;
      const quote = s[i];
      if (quote === '"' || quote === "'") {
        const close = s.indexOf(quote, i + 1);
        if (close === -1) return { attrs: null, end: -1 };
        value = s.slice(i + 1, close);
        i = close + 1;
      } else {
        const valueStart = i;
        while (i < n && !WHITESPACE.test(s[i]) && s[i] !== '>' && s[i] !== '<') i++;
        value = s.slice(valueStart, i);
      }
    }
    if (name && name.length <= MAX_ATTRIBUTE_NAME && !(name in attrs)) attrs[name] = value;
  }
}

/**
 * Extracts social-preview tags from raw HTML without a DOM.
 * The output is untrusted raw text: callers must escape it before rendering
 * and validate any URL (scheme, host) before using or fetching it.
 */
export function parseOgTags(html: string): {
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
} {
  let source = html.slice(0, MAX_HTML_LENGTH);
  const headEnd = HEAD_END.exec(source);
  if (headEnd) source = source.slice(0, headEnd.index);

  const found = new Map<string, string>();
  META_START.lastIndex = 0;
  for (let start = META_START.exec(source); start; start = META_START.exec(source)) {
    const { attrs, end } = scanMetaTag(source, start.index + 5);
    if (end === -1) break;
    META_START.lastIndex = end;
    if (!attrs) continue;
    const key = (attrs.property ?? attrs.name)?.trim().toLowerCase();
    const content = attrs.content === undefined ? '' : decodeEntities(attrs.content).trim();
    if (key && content && !found.has(key)) found.set(key, content);
  }

  const result: { title?: string; description?: string; image?: string; siteName?: string } = {};
  const title = found.get('og:title') ?? found.get('twitter:title');
  const description = found.get('og:description') ?? found.get('twitter:description');
  const image = found.get('og:image') ?? found.get('twitter:image');
  const siteName = found.get('og:site_name');
  if (title) result.title = title;
  if (description) result.description = description;
  if (image) result.image = image;
  if (siteName) result.siteName = siteName;
  return result;
}
