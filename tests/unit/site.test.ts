import { describe, expect, it } from 'vitest';
import { resolveSiteUrl } from '../../src/lib/site';

describe('resolveSiteUrl', () => {
  const origin = 'https://req.example';

  it('uses PUBLIC_SITE_URL when it is an http(s) URL, without trailing slashes', () => {
    expect(resolveSiteUrl('https://gardenmood.it/', origin)).toBe('https://gardenmood.it');
    expect(resolveSiteUrl('http://localhost:4321//', origin)).toBe('http://localhost:4321');
  });

  it('falls back to the request origin when the value is missing or not http(s)', () => {
    expect(resolveSiteUrl(undefined, origin)).toBe(origin);
    expect(resolveSiteUrl('', origin)).toBe(origin);
    expect(resolveSiteUrl('gardenmood.it', origin)).toBe(origin);
    expect(resolveSiteUrl('/relative', origin)).toBe(origin);
    expect(resolveSiteUrl('javascript:alert(1)', origin)).toBe(origin);
    expect(resolveSiteUrl('ftp://gardenmood.it', origin)).toBe(origin);
  });

  it('strips a trailing slash from the request origin too', () => {
    expect(resolveSiteUrl(undefined, 'https://req.example/')).toBe('https://req.example');
  });
});
