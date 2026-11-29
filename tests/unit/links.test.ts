import { describe, expect, it } from 'vitest';
import { extractSpotify, extractYouTubeId, isPublicHostname, isValidUrl } from '../../src/lib/links';

describe('extractSpotify', () => {
  it('parses a track url with locale and tracking params', () => {
    expect(extractSpotify('https://open.spotify.com/intl-it/track/7eqoqGkKwgOaWNNHx90uEZ?si=abc')).toEqual({
      type: 'track',
      id: '7eqoqGkKwgOaWNNHx90uEZ',
      cleanUrl: 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ',
      embedUrl: 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0',
    });
  });

  it('returns null for non-spotify hosts', () => {
    expect(extractSpotify('https://example.com/track/abc')).toBeNull();
  });
});

describe('extractYouTubeId', () => {
  const id = 'dQw4w9WgXcQ';

  it('parses youtu.be, watch, shorts, embed, live and alternate hosts', () => {
    expect(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=10')).toBe(id);
    expect(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe(id);
    expect(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe(id);
    expect(extractYouTubeId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe(id);
    expect(extractYouTubeId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share')).toBe(id);
    expect(extractYouTubeId('https://m.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(id);
    expect(extractYouTubeId('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(id);
  });

  it('returns null for non-youtube hosts even with a similar path', () => {
    expect(extractYouTubeId('https://example.com/shorts/dQw4w9WgXcQ')).toBeNull();
    expect(extractYouTubeId('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractYouTubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('returns null for malformed ids or urls', () => {
    expect(extractYouTubeId('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(extractYouTubeId('https://www.youtube.com/shorts/dQw4w9WgXc!')).toBeNull();
    expect(extractYouTubeId('not a url')).toBeNull();
  });
});

describe('isValidUrl', () => {
  it('accepts only http and https', () => {
    expect(isValidUrl('https://example.com/a')).toBe(true);
    expect(isValidUrl('  http://example.com ')).toBe(true);
    expect(isValidUrl('javascript:alert(1)')).toBe(false);
    expect(isValidUrl('ftp://example.com')).toBe(false);
    expect(isValidUrl('nope')).toBe(false);
  });
});

describe('isPublicHostname', () => {
  it('accepts public names and ips', () => {
    expect(isPublicHostname('nssmag.com')).toBe(true);
    expect(isPublicHostname('93.184.216.34')).toBe(true);
    expect(isPublicHostname('172.32.0.1')).toBe(true);
    expect(isPublicHostname('2606:2800:220:1:248:1893:25c8:1946')).toBe(true);
  });

  it('rejects localhost variants, including trailing dot and case', () => {
    expect(isPublicHostname('localhost')).toBe(false);
    expect(isPublicHostname('LOCALHOST')).toBe(false);
    expect(isPublicHostname('localhost.')).toBe(false);
    expect(isPublicHostname('app.localhost')).toBe(false);
  });

  it('rejects internal-only suffixes', () => {
    expect(isPublicHostname('printer.local')).toBe(false);
    expect(isPublicHostname('db.internal')).toBe(false);
    expect(isPublicHostname('db.internal.')).toBe(false);
  });

  it('rejects unspecified and loopback IPv4', () => {
    expect(isPublicHostname('0.0.0.0')).toBe(false);
    expect(isPublicHostname('127.0.0.1')).toBe(false);
    expect(isPublicHostname('127.255.255.254')).toBe(false);
  });

  it('rejects private IPv4 ranges', () => {
    expect(isPublicHostname('10.1.2.3')).toBe(false);
    expect(isPublicHostname('172.16.0.1')).toBe(false);
    expect(isPublicHostname('172.31.255.255')).toBe(false);
    expect(isPublicHostname('192.168.1.10')).toBe(false);
  });

  it('rejects link-local IPv4 (cloud metadata)', () => {
    expect(isPublicHostname('169.254.169.254')).toBe(false);
  });

  it('rejects IPv4 octets with leading zeros (legacy octal notation)', () => {
    expect(isPublicHostname('012.0.0.1')).toBe(false); // octal 012 = 10
    expect(isPublicHostname('0177.0.0.1')).toBe(false); // octal 0177 = 127
    expect(isPublicHostname('10.00.0.1')).toBe(false);
  });

  it('rejects IPv6 loopback and unspecified, bare or bracketed', () => {
    expect(isPublicHostname('::1')).toBe(false);
    expect(isPublicHostname('[::1]')).toBe(false);
    expect(isPublicHostname('::')).toBe(false);
    expect(isPublicHostname('[::]')).toBe(false);
  });

  it('rejects IPv6 unique-local and link-local', () => {
    expect(isPublicHostname('fc00::1')).toBe(false);
    expect(isPublicHostname('fd12:3456:789a::1')).toBe(false);
    expect(isPublicHostname('[FD12::1]')).toBe(false);
    expect(isPublicHostname('fe80::1')).toBe(false);
    expect(isPublicHostname('febf::1')).toBe(false);
  });

  it('rejects IPv4-mapped IPv6 pointing to private addresses', () => {
    expect(isPublicHostname('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicHostname('[::ffff:7f00:1]')).toBe(false);
    expect(isPublicHostname('[::ffff:c0a8:010a]')).toBe(false);
    expect(isPublicHostname('::ffff:10.0.0.1')).toBe(false);
  });

  it('works with the hostname returned by URL', () => {
    expect(isPublicHostname(new URL('http://[::1]/x').hostname)).toBe(false);
    expect(isPublicHostname(new URL('http://[::ffff:127.0.0.1]/x').hostname)).toBe(false);
    expect(isPublicHostname(new URL('http://0x7f.1/x').hostname)).toBe(false);
  });

  it('rejects empty or non-hostname input', () => {
    expect(isPublicHostname('')).toBe(false);
  });
});
