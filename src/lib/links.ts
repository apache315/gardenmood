export interface SpotifyLink {
  type: 'track' | 'album' | 'playlist' | 'episode';
  id: string;
  cleanUrl: string;
  embedUrl: string;
}

function parseHttpUrl(s: string): URL | null {
  try {
    const u = new URL(s.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

export function isValidUrl(s: string): boolean {
  return parseHttpUrl(s) !== null;
}

export function extractSpotify(url: string): SpotifyLink | null {
  const u = parseHttpUrl(url);
  if (!u || u.hostname !== 'open.spotify.com') return null;
  const m = u.pathname.match(/^\/(?:intl-[a-z]+\/)?(track|album|playlist|episode)\/([a-zA-Z0-9]+)/);
  if (!m) return null;
  const type = m[1] as SpotifyLink['type'];
  const id = m[2];
  return {
    type,
    id,
    cleanUrl: `https://open.spotify.com/${type}/${id}`,
    embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`,
  };
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeId(url: string): string | null {
  const u = parseHttpUrl(url);
  if (!u) return null;

  let candidate: string | null = null;
  if (u.hostname === 'youtu.be') {
    candidate = u.pathname.split('/')[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(u.hostname)) {
    const [, first, second] = u.pathname.split('/');
    if (first === 'watch') candidate = u.searchParams.get('v');
    else if (first === 'shorts' || first === 'embed' || first === 'live') candidate = second ?? null;
  }
  return candidate && YOUTUBE_ID.test(candidate) ? candidate : null;
}

// ---- SSRF guard -----------------------------------------------------------

function isNonPublicIPv4(a: number, b: number): boolean {
  return (
    a === 0 || // "this" network, incl. 0.0.0.0
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast and reserved
  );
}

function parseIPv4(host: string): [number, number, number, number] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  // Leading zeros mean octal under legacy inet_aton rules (012 = 10): refuse, don't guess.
  if (m.slice(1).some((s) => /^0\d/.test(s))) return null;
  const o = m.slice(1).map(Number) as [number, number, number, number];
  return o.every((n) => n <= 255) ? o : null;
}

// Expands an IPv6 literal to 8 16-bit groups, or null if it is not parseable.
function parseIPv6(host: string): number[] | null {
  if (host.includes('%') || (host.match(/::/g) ?? []).length > 1) return null;

  let tail: number[] = [];
  let text = host;
  const lastColon = host.lastIndexOf(':');
  if (host.slice(lastColon + 1).includes('.')) {
    const v4 = parseIPv4(host.slice(lastColon + 1));
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    text = host.slice(0, lastColon + 1) + '0:0';
  }

  const [head, rest] = text.split('::');
  const toGroups = (s: string) => (s === '' ? [] : s.split(':'));
  const left = toGroups(head);
  const right = rest === undefined ? [] : toGroups(rest);
  const missing = 8 - left.length - right.length;
  if (rest === undefined ? left.length !== 8 : missing < 1) return null;

  const groups = [...left, ...Array(rest === undefined ? 0 : missing).fill('0'), ...right].map((g) =>
    /^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN,
  );
  if (groups.length !== 8 || groups.some(Number.isNaN)) return null;
  if (tail.length) groups.splice(6, 2, ...tail);
  return groups;
}

function isNonPublicIPv6(g: number[]): boolean {
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 5).every((x) => x === 0)) {
    if (g[5] === 0) return true; // ::1 and deprecated IPv4-compatible ::a.b.c.d
    if (g[5] === 0xffff) return isNonPublicIPv4(g[6] >> 8, g[6] & 0xff); // IPv4-mapped
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x64 && g[1] === 0xff9b) return isNonPublicIPv4(g[6] >> 8, g[6] & 0xff); // NAT64
  if (g[0] === 0x2002) return isNonPublicIPv4(g[1] >> 8, g[1] & 0xff); // 6to4
  return false;
}

// Strict on purpose: when unsure whether an address is public, answer false.
export function isPublicHostname(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h) return false;

  if (h.includes(':')) {
    const groups = parseIPv6(h);
    return groups !== null && !isNonPublicIPv6(groups);
  }

  const v4 = parseIPv4(h);
  if (v4) return !isNonPublicIPv4(v4[0], v4[1]);

  // Names made only of numeric labels (decimal/hex/octal shorthand such as
  // "2130706433" or "0x7f.1") are IPv4 in disguise: refuse them.
  if (h.split('.').every((label) => /^(0x[0-9a-f]*|\d+)$/.test(label))) return false;

  if (!h.includes('.')) return false; // single-label names resolve on internal networks
  if (h === 'localhost' || h.endsWith('.localhost')) return false;
  if (h.endsWith('.local') || h.endsWith('.internal')) return false;
  return true;
}
