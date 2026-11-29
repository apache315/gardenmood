import { describe, expect, it } from 'vitest';
import { parseOgTags, postOgMeta } from '../../src/lib/og';
import type { Post } from '../../src/lib/types';

const base: Post = {
  id: '1',
  slug: 'nights-ab12',
  category: 'musica',
  title: 'Nights',
  subtitle: 'Frank Ocean · Blonde',
  extra: '',
  note: 'Un beat switch a metà brano.',
  url: null,
  spotifyEmbedUrl: null,
  youtubeId: null,
  domain: null,
  imageUrl: null,
  pinned: false,
  createdAt: '2026-11-24T10:00:00Z',
};

describe('postOgMeta', () => {
  const thought: Post = {
    ...base,
    category: 'pensieri',
    title: '',
    imageUrl: null,
    note: 'Il gusto personale non è accumulare roba a caso: è saper tagliare il 95% del rumore di fondo.',
  };

  it('uses the first 60 chars of the note when there is no title', () => {
    const og = postOgMeta(thought, 'https://garden.example');
    expect(og.title).toBe('Il gusto personale non è accumulare roba a caso: è saper ta…');
    expect(og.image).toBe('https://garden.example/og-default.png');
    expect(og.url).toBe('https://garden.example/p/' + thought.slug);
    expect(og.description.length).toBeLessThanOrEqual(155);
  });

  it('keeps a short note whole (no ellipsis) when used as title', () => {
    const og = postOgMeta({ ...base, title: '', note: 'Breve nota.' }, 'https://garden.example');
    expect(og.title).toBe('Breve nota.');
  });

  it('prefers the title when present', () => {
    expect(postOgMeta(base, 'https://garden.example').title).toBe('Nights');
  });

  it('uses an https image as og:image', () => {
    const og = postOgMeta({ ...base, imageUrl: 'https://cdn.example/a.jpg' }, 'https://garden.example');
    expect(og.image).toBe('https://cdn.example/a.jpg');
  });

  it('falls back to the default image for data: or http images', () => {
    expect(postOgMeta({ ...base, imageUrl: 'data:image/svg+xml;base64,AAAA' }, 'https://garden.example').image)
      .toBe('https://garden.example/og-default.png');
    expect(postOgMeta({ ...base, imageUrl: 'http://cdn.example/a.jpg' }, 'https://garden.example').image)
      .toBe('https://garden.example/og-default.png');
  });

  it('strips a trailing slash from siteUrl', () => {
    const og = postOgMeta(base, 'https://garden.example/');
    expect(og.url).toBe('https://garden.example/p/nights-ab12');
    expect(og.image).toBe('https://garden.example/og-default.png');
  });

  it('truncates a long note description to 155 chars with an ellipsis', () => {
    const og = postOgMeta({ ...base, note: 'parola '.repeat(60) }, 'https://garden.example');
    expect(og.description.length).toBeLessThanOrEqual(155);
    expect(og.description.endsWith('…')).toBe(true);
  });

  it('collapses whitespace in the description', () => {
    const og = postOgMeta({ ...base, note: 'uno\n\n  due\tre' }, 'https://garden.example');
    expect(og.description).toBe('uno due re');
  });

  it('falls back to subtitle, then title, then site defaults when note is empty', () => {
    const s = 'https://garden.example';
    expect(postOgMeta({ ...base, note: '' }, s).description).toBe('Frank Ocean · Blonde');
    expect(postOgMeta({ ...base, note: '', subtitle: '' }, s).description).toBe('Nights');
    expect(postOgMeta({ ...base, note: '', subtitle: '', title: '' }, s).description)
      .toBe('Cose che hanno suscitato il mio interesse.');
  });

  it('truncates on code points: no lone surrogate before the ellipsis (title)', () => {
    const note = 'a'.repeat(58) + '😀' + 'b'.repeat(10);
    const og = postOgMeta({ ...base, title: '', note }, 'https://garden.example');
    expect(og.title).toBe('a'.repeat(58) + '😀…');
    expect(Array.from(og.title).length).toBe(60);
    expect(og.title).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('truncates on code points: no lone surrogate before the ellipsis (description)', () => {
    const note = 'a'.repeat(153) + '😀' + 'b'.repeat(40);
    const og = postOgMeta({ ...base, note }, 'https://garden.example');
    expect(og.description).toBe('a'.repeat(153) + '😀…');
    expect(Array.from(og.description).length).toBe(155);
  });

  it('does not truncate a note of exactly 60 / 155 code points', () => {
    const emoji60 = '😀'.repeat(60);
    expect(postOgMeta({ ...base, title: '', note: emoji60 }, 'https://g.example').title).toBe(emoji60);
    const emoji155 = '😀'.repeat(155);
    expect(postOgMeta({ ...base, note: emoji155 }, 'https://g.example').description).toBe(emoji155);
  });

  it('falls back to subtitle then site title when title and note are empty', () => {
    const s = 'https://garden.example';
    expect(postOgMeta({ ...base, title: '', note: '' }, s).title).toBe('Frank Ocean · Blonde');
    expect(postOgMeta({ ...base, title: '', note: '', subtitle: '' }, s).title).toBe('MY FEED // ARCHIVE');
  });
});

describe('parseOgTags', () => {
  it('reads og tags in any attribute order and decodes entities', () => {
    expect(
      parseOgTags('<meta property="og:title" content="Ciao &amp; addio"><meta content="https://x/i.jpg" property="og:image">'),
    ).toEqual({ title: 'Ciao & addio', image: 'https://x/i.jpg' });
  });

  it('accepts single quotes and case-insensitive property/name', () => {
    expect(
      parseOgTags("<META PROPERTY='og:description' CONTENT='It&#39;s &quot;fine&quot; &lt;b&gt;'><meta name='og:site_name' content='Site'>"),
    ).toEqual({ description: 'It\'s "fine" <b>', siteName: 'Site' });
  });

  it('decodes hex and decimal numeric entities', () => {
    expect(parseOgTags('<meta property="og:title" content="a&#x27;b &#65;">')).toEqual({ title: "a'b A" });
  });

  it('falls back to twitter tags only when the og one is missing', () => {
    const html =
      '<meta name="twitter:title" content="TW title"><meta property="og:title" content="OG title">' +
      '<meta name="twitter:description" content="TW desc"><meta name="twitter:image" content="https://x/t.jpg">';
    expect(parseOgTags(html)).toEqual({ title: 'OG title', description: 'TW desc', image: 'https://x/t.jpg' });
  });

  it('returns an empty object when there are no tags', () => {
    expect(parseOgTags('<html><head><title>x</title></head></html>')).toEqual({});
  });

  it('ignores tags past the first 512KB', () => {
    const html = ' '.repeat(512 * 1024) + '<meta property="og:title" content="late">';
    expect(parseOgTags(html)).toEqual({});
  });

  it('handles ">" inside quoted values and nested quotes of the other kind', () => {
    expect(parseOgTags('<meta property="og:title" content="a > b">')).toEqual({ title: 'a > b' });
    expect(parseOgTags("<meta property=\"og:description\" content='x \"quoted\" y'>")).toEqual({
      description: 'x "quoted" y',
    });
  });

  it('only looks at the head: ignores tags after </head> (case-insensitive)', () => {
    const html =
      '<head><meta property="og:title" content="in head"></HEAD><body><meta property="og:image" content="https://x/late.jpg">';
    expect(parseOgTags(html)).toEqual({ title: 'in head' });
  });

  it('ignores anything past the first 128KB', () => {
    const html = '<meta property="og:title" content="early">' + ' '.repeat(128 * 1024) +
      '<meta property="og:image" content="https://x/late.jpg">';
    expect(parseOgTags(html)).toEqual({ title: 'early' });
  });

  it('resumes after a malformed tag', () => {
    expect(parseOgTags('<meta <meta property="og:title" content="ok">')).toEqual({ title: 'ok' });
  });

  // Output is untrusted raw text: callers must escape it and validate URLs.
  it('decodes entities exactly once', () => {
    expect(parseOgTags('<meta property="og:title" content="&amp;lt;b&amp;gt;">')).toEqual({ title: '&lt;b&gt;' });
  });

  it('leaves out-of-range and null numeric entities untouched without throwing', () => {
    expect(parseOgTags('<meta property="og:title" content="x&#99999999;y">')).toEqual({ title: 'x&#99999999;y' });
    expect(parseOgTags('<meta property="og:title" content="x&#0;y">')).toEqual({ title: 'x&#0;y' });
  });
});

// Each input is 512KB of raw adversarial HTML. The parser must stay linear:
// a quadratic implementation takes seconds to minutes here.
describe('parseOgTags is linear-time on adversarial input', () => {
  const SIZE = 512 * 1024;
  const BUDGET_MS = 250;
  const cases: Record<string, string> = {
    'repeated unterminated <meta': '<meta '.repeat(Math.ceil(SIZE / 6)),
    'one tag with a huge attribute name': '<meta ' + 'a'.repeat(SIZE) + '>',
    'one terminated tag with a huge name, padded to 512KB':
      '<meta ' + 'a'.repeat(100 * 1024) + '>' + ' '.repeat(SIZE - 100 * 1024 - 7),
    'one unterminated tag with a huge name': '<meta ' + 'a'.repeat(SIZE),
    'repeated open quotes': '<meta content="'.repeat(Math.ceil(SIZE / 15)),
    'repeated unquoted attributes': '<meta property=og:title content='.repeat(Math.ceil(SIZE / 32)),
    'long run of &# entities': '<meta property="og:title" content="' + '&#'.repeat(SIZE / 2) + '">',
    'long run of &#x entities': '<meta property="og:title" content="' + '&#x'.repeat(SIZE / 3) + '">',
    'one huge numeric entity without ;': '<meta property="og:title" content="&#' + '1'.repeat(SIZE) + '">',
  };

  for (const [name, input] of Object.entries(cases)) {
    it(`finishes under ${BUDGET_MS}ms: ${name}`, () => {
      const start = performance.now();
      parseOgTags(input);
      expect(performance.now() - start).toBeLessThan(BUDGET_MS);
    });
  }
});
