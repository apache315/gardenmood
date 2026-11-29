import { describe, expect, it } from 'vitest';
import { pickEnv } from '../../src/lib/env';

// pickEnv is the pure core of readEnv. The real `import.meta.env` branch of
// readEnv cannot be exercised under vitest (vi.stubEnv writes to both
// process.env and import.meta.env), so precedence is tested here.
describe('pickEnv', () => {
  it('prefers process.env over import.meta.env', () => {
    expect(pickEnv('X', { X: 'proc' }, { X: 'meta' })).toBe('proc');
  });

  it('falls back to import.meta.env when process.env has no value', () => {
    expect(pickEnv('X', {}, { X: 'meta' })).toBe('meta');
    expect(pickEnv('X', undefined, { X: 'meta' })).toBe('meta');
  });

  it('treats an empty string in process.env as unset', () => {
    expect(pickEnv('X', { X: '' }, { X: 'meta' })).toBe('meta');
  });

  it('returns undefined when neither source has it', () => {
    expect(pickEnv('X', {}, {})).toBeUndefined();
    expect(pickEnv('X', undefined, undefined)).toBeUndefined();
  });
});
