// Generated placeholder art for posts without an image (ported from the
// prototype). Data URIs are for <img src> rendering only, never stored.

const PALETTES = [
  { bg: '#111814', c1: '#1ED760', c2: '#0B3B1E' },
  { bg: '#1C110C', c1: '#FF5500', c2: '#4A1800' },
  { bg: '#13131A', c1: '#A855F7', c2: '#2E1065' },
  { bg: '#161616', c1: '#F59E0B', c2: '#451A03' },
] as const;

const escapeXml = (s: string): string =>
  s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

const toDataUri = (svg: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/\s*\n\s*/g, ''))}`;

/** Small deterministic string hash (FNV-1a + finalizer, 32 bit). */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Murmur3 finalizer: FNV's low bits barely change between similar slugs.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/**
 * Square 400x400 artwork. Palette and circle positions come from a hash of
 * the seed (the slug), so each post keeps the same art on every render.
 */
export function buildArtworkSVG(seed: string, label: string): string {
  const h = hashString(seed);
  const t = PALETTES[h % PALETTES.length];
  const bigX = 220 + ((h >>> 2) % 5) * 30; // 220..340
  const bigY = 90 + ((h >>> 5) % 4) * 30; // 90..180
  const smallX = 120 + ((h >>> 8) % 4) * 30; // 120..210
  const smallY = 200 + ((h >>> 11) % 3) * 30; // 200..260
  return toDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
      <rect width="400" height="400" fill="${t.bg}"/>
      <circle cx="${bigX}" cy="${bigY}" r="140" fill="${t.c2}"/>
      <circle cx="${smallX}" cy="${smallY}" r="95" fill="${t.c1}" fill-opacity="0.88"/>
      <rect x="28" y="28" width="344" height="344" rx="20" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="2"/>
      <text x="44" y="346" font-family="monospace" font-size="14" font-weight="bold" fill="#ffffff" fill-opacity="0.75">${escapeXml(label)}</text>
    </svg>`);
}

/** Vertical 300x450 film poster carrying the title and subtitle. */
export function buildPosterSVG(title: string, subtitle: string): string {
  const name = escapeXml(Array.from(title.toUpperCase()).slice(0, 18).join(''));
  const sub = escapeXml(Array.from(subtitle.toUpperCase()).slice(0, 32).join(''));
  return toDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#FF5500"/>
          <stop offset="55%" stop-color="#1A0B05"/>
          <stop offset="100%" stop-color="#090909"/>
        </linearGradient>
      </defs>
      <rect width="300" height="450" fill="url(#g)"/>
      <circle cx="150" cy="185" r="76" fill="#090909" fill-opacity="0.72" stroke="#FF5500" stroke-width="2"/>
      <text x="150" y="345" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="22" letter-spacing="3" fill="#FFFFFF">${name}</text>
      <text x="150" y="372" text-anchor="middle" font-family="monospace" font-size="11" fill="#A3A3A3">${sub}</text>
    </svg>`);
}
