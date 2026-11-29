import { describe, expect, it } from 'vitest';
import { latestOnly } from '../../src/lib/latest';

describe('latestOnly', () => {
  it('only the most recent ticket is current', () => {
    const latest = latestOnly();
    const first = latest.next();
    const second = latest.next();
    expect(latest.isCurrent(first)).toBe(false);
    expect(latest.isCurrent(second)).toBe(true);
  });

  it('invalidate() makes every pending ticket stale', () => {
    const latest = latestOnly();
    const ticket = latest.next();
    latest.invalidate();
    expect(latest.isCurrent(ticket)).toBe(false);
  });

  it('a slow earlier task cannot overwrite a later one', async () => {
    const latest = latestOnly();
    let shown = '';
    const run = async (value: string, ms: number) => {
      const ticket = latest.next();
      await new Promise((r) => setTimeout(r, ms));
      if (latest.isCurrent(ticket)) shown = value;
    };
    await Promise.all([run('first (slow)', 20), run('second (fast)', 1)]);
    expect(shown).toBe('second (fast)');
  });
});
