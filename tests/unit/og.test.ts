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
      .toBe('Archivio curato. Niente algoritmo.');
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
});
