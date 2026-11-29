import { describe, expect, it } from 'vitest';
import { embedFor, playerSrc } from '../../src/lib/embeds';
import type { Post } from '../../src/lib/types';

const base: Post = {
  id: '1', slug: 'x', category: 'musica', title: 'T', subtitle: '', extra: '', note: '',
  url: null, spotifyEmbedUrl: null, youtubeId: null, domain: null, imageUrl: null,
  pinned: false, createdAt: '2026-11-24T10:00:00Z',
};
const spotify = (spotifyEmbedUrl: string | null) => embedFor({ ...base, spotifyEmbedUrl });
const youtube = (youtubeId: string | null) => embedFor({ ...base, youtubeId });

describe('embedFor: spotify', () => {
  it('accepts a track embed url and sizes it 152', () => {
    const url = 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0';
    expect(spotify(url)).toEqual({ kind: 'spotify', src: url, height: 152 });
  });

  it('sizes episodes 152 and albums/playlists 352', () => {
    expect(spotify('https://open.spotify.com/embed/episode/abc123')?.height).toBe(152);
    expect(spotify('https://open.spotify.com/embed/album/abc123')?.height).toBe(352);
    expect(spotify('https://open.spotify.com/embed/playlist/abc123')?.height).toBe(352);
  });

  it.each([
    ['javascript scheme', 'javascript:alert(1)'],
    ['http instead of https', 'http://open.spotify.com/embed/track/abc'],
    ['other host', 'https://evil.example/embed/track/abc'],
    ['lookalike host prefix', 'https://open.spotify.com.evil.example/embed/track/abc'],
    ['userinfo trick', 'https://open.spotify.com@evil.example/embed/track/abc'],
    ['trailing quote', 'https://open.spotify.com/embed/track/abc"'],
    ['attribute breakout', 'https://open.spotify.com/embed/track/abc" onload="alert(1)'],
    ['angle bracket in query', 'https://open.spotify.com/embed/track/abc?x=<script>'],
    ['trailing newline', 'https://open.spotify.com/embed/track/abc\n'],
    ['unknown type', 'https://open.spotify.com/embed/artist/abc'],
    ['non-embed path', 'https://open.spotify.com/track/abc'],
    ['empty id', 'https://open.spotify.com/embed/track/'],
    ['path traversal', 'https://open.spotify.com/embed/track/../../x'],
    ['empty string', ''],
  ])('rejects %s', (_label, value) => {
    expect(spotify(value)).toBeNull();
  });
});

describe('embedFor: youtube', () => {
  it('uses the privacy-enhanced host', () => {
    expect(youtube('dQw4w9WgXcQ')).toEqual({
      kind: 'youtube',
      src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      height: 315,
    });
  });

  it.each([
    ['12 characters', 'dQw4w9WgXcQa'],
    ['10 characters', 'dQw4w9WgXc'],
    ['trailing quote', 'dQw4w9WgXc"'],
    ['slash', 'dQw4w9/gXcQ'],
    ['space', 'dQw4w9 gXcQ'],
    ['trailing newline', 'dQw4w9WgXcQ\n'],
    ['empty string', ''],
  ])('rejects %s', (_label, value) => {
    expect(youtube(value)).toBeNull();
  });
});

describe('embedFor: precedence', () => {
  it('prefers a valid spotify embed, falls back to youtube when spotify is invalid', () => {
    const valid = 'https://open.spotify.com/embed/track/abc';
    expect(embedFor({ ...base, spotifyEmbedUrl: valid, youtubeId: 'dQw4w9WgXcQ' })?.kind).toBe('spotify');
    expect(embedFor({ ...base, spotifyEmbedUrl: 'javascript:alert(1)', youtubeId: 'dQw4w9WgXcQ' })?.kind).toBe('youtube');
  });

  it('returns null when there is nothing to embed', () => {
    expect(embedFor(base)).toBeNull();
  });
});

describe('playerSrc', () => {
  const yt = { kind: 'youtube' as const, src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', height: 315 };
  const sp = { kind: 'spotify' as const, src: 'https://open.spotify.com/embed/track/abc?theme=0', height: 152 };

  it('adds autoplay to youtube only when asked', () => {
    expect(playerSrc(yt, true)).toBe(`${yt.src}?autoplay=1`);
    expect(playerSrc(yt, false)).toBe(yt.src);
  });

  it('never alters spotify urls', () => {
    expect(playerSrc(sp, true)).toBe(sp.src);
    expect(playerSrc(sp, false)).toBe(sp.src);
  });
});
