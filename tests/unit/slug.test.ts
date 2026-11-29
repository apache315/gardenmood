import { describe, expect, it } from 'vitest';
import { makeSlug, slugify } from '../../src/lib/slug';

describe('slugify', () => {
  it('strips apostrophes and punctuation', () => {
    expect(slugify('La Haine (L’odio)')).toBe('la-haine-lodio');
    expect(slugify("L'odio")).toBe('lodio');
  });

  it('strips diacritics', () => {
    expect(slugify('Àccènti è perché')).toBe('accenti-e-perche');
  });

  it('falls back to "post" when nothing usable remains', () => {
    expect(slugify('   ')).toBe('post');
    expect(slugify('!!!')).toBe('post');
  });

  it('caps length at 60 without a trailing dash', () => {
    expect(slugify('x'.repeat(200)).length).toBeLessThanOrEqual(60);
    const cut = slugify(`${'a'.repeat(59)} bbb`);
    expect(cut.length).toBeLessThanOrEqual(60);
    expect(cut.endsWith('-')).toBe(false);
  });
});

describe('makeSlug', () => {
  it('appends a 4 char base36 suffix derived from time', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(makeSlug('Nights', now)).toMatch(/^nights-[a-z0-9]{4}$/);
    expect(makeSlug('Nights', now)).toBe(`nights-${now.getTime().toString(36).slice(-4)}`);
  });
});
