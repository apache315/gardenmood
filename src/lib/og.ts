import type { Post } from './types';

const SITE_TITLE = 'MY FEED // ARCHIVE';
const SITE_DESCRIPTION = 'Archivio curato. Niente algoritmo.';
const TITLE_MAX = 60;
const DESCRIPTION_MAX = 155;

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim();

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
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

const MAX_HTML_LENGTH = 512 * 1024;
const META_TAG = /<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const ATTRIBUTE = /([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;

const NAMED_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' };

function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot));/gi, (match, hex, dec, named) => {
    if (named) return NAMED_ENTITIES[named.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function readAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of tag.matchAll(ATTRIBUTE)) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

export function parseOgTags(html: string): {
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
} {
  const found = new Map<string, string>();
  for (const tag of html.slice(0, MAX_HTML_LENGTH).matchAll(META_TAG)) {
    const attrs = readAttributes(tag[0]);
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
