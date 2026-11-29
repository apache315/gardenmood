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

  const decode = (title: string) => decodeURIComponent(buildPosterSVG(title, 'x').split(',').slice(1).join(','));

  it('wraps a long title on several lines instead of cutting it', () => {
    const svg = decode('La coscienza di Zeno');
    expect(svg).toContain('LA COSCIENZA DI');
    expect(svg).toContain('>ZENO<');
  });

  it('keeps a short title on one line', () => {
    expect((decode('Superbad').match(/font-size="20"/g) ?? []).length).toBe(1);
  });

  it('cuts a very long title at three lines with an ellipsis', () => {
    const svg = decode('The Lord of the Rings: The Return of the King');
    expect((svg.match(/font-size="20"/g) ?? []).length).toBe(3);
    expect(svg).toContain('…');
  });

  it('splits a single very long word instead of overflowing', () => {
    const svg = decode('Supercalifragilisticexpialidocious');
    expect(svg).toContain('SUPERCALIFRAGIL');
  });
});
