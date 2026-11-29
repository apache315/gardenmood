import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.doUnmock('../../src/lib/posts');
});

const call = async () => {
  const { GET } = await import('../../src/pages/api/health');
  return GET({} as Parameters<typeof GET>[0]);
};

describe('GET /api/health', () => {
  it('reports ok and the number of posts, never cached', async () => {
    vi.stubEnv('POSTS_SOURCE', 'fixture');
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({ ok: true, posts: 6 });
  });

  it('answers 503 without leaking details when the source fails', async () => {
    vi.doMock('../../src/lib/posts', () => ({
      getPostsSource: () => ({
        listPosts: async () => {
          throw new Error('connection string postgres://secret');
        },
        getPostBySlug: async () => null,
      }),
    }));
    const res = await call();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: false });
    expect(text).not.toContain('secret');
  });
});
