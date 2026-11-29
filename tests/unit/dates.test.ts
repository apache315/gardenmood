import { describe, expect, it } from 'vitest';
import { formatPostDate } from '../../src/lib/dates';

// now = 29 nov 2026, 21:00 Europe/Rome
const now = new Date('2026-11-29T20:00:00Z');

describe('formatPostDate', () => {
  it('formats today and yesterday with time in Rome', () => {
    expect(formatPostDate('2026-11-29T17:40:00Z', now)).toBe('Oggi · 18:40');
    expect(formatPostDate('2026-11-28T22:15:00Z', now)).toBe('Ieri · 23:15');
  });

  it('formats older dates, adding the year only when it differs', () => {
    expect(formatPostDate('2026-11-26T10:00:00Z', now)).toBe('26 nov');
    expect(formatPostDate('2025-11-26T10:00:00Z', now)).toBe('26 nov 2025');
  });

  it('decides today by calendar day in Rome, not by 24h difference', () => {
    // 23:30Z on 28 nov is 00:30 on 29 nov in Rome
    expect(formatPostDate('2026-11-28T23:30:00Z', now)).toBe('Oggi · 00:30');
    // 23:30Z on 27 nov is 00:30 on 28 nov in Rome, only ~45h before now
    expect(formatPostDate('2026-11-27T23:30:00Z', now)).toBe('Ieri · 00:30');
  });

  it('uses lowercase short italian months without dots', () => {
    expect(formatPostDate('2026-09-03T10:00:00Z', now)).toBe('3 set');
    expect(formatPostDate('2026-05-03T10:00:00Z', now)).toBe('3 mag');
  });

  it('compares the year in Rome across new year', () => {
    // 31 dec 23:30Z is already 1 jan in Rome
    const jan = new Date('2027-01-01T12:00:00Z');
    expect(formatPostDate('2026-12-31T23:30:00Z', jan)).toBe('Oggi · 00:30');
    expect(formatPostDate('2026-12-30T10:00:00Z', jan)).toBe('30 dic 2026');
  });
});
