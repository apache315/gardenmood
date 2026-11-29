import { describe, expect, it } from 'vitest';
import { buildArtworkSVG, buildPosterSVG } from '../../src/lib/artwork';

describe('buildArtworkSVG', () => {
  it('returns an SVG data URI, deterministic per seed', () => {
    const a = buildArtworkSVG('actual-life-3', 'SOUND // 01');
    expect(a).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(buildArtworkSVG('actual-life-3', 'SOUND // 01')).toBe(a);
    expect(decodeURIComponent(a)).toContain('SOUND // 01');
  });

  it('varies across seeds', () => {
    const seeds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(new Set(seeds.map((s) => buildArtworkSVG(s, 'x'))).size).toBeGreaterThan(1);
  });
});

describe('buildPosterSVG', () => {
  it('escapes markup in the title so the SVG stays well-formed', () => {
    const svg = decodeURIComponent(buildPosterSVG('<script>&', 'x').split(',')[1]);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&#60;SCRIPT&#62;&#38;');
  });
});
