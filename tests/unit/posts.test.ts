import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabasePostsSource, getPostsSource, rowToPost, type PostsClient } from '../../src/lib/posts';
import { fixturePosts } from '../../src/lib/posts.fixture';
import { readEnv } from '../../src/lib/env';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('rowToPost', () => {
  it('maps snake_case columns to camelCase', () => {
    const post = rowToPost({
      id: '1', slug: 'nights-ab12', category: 'musica', title: 'Nights', subtitle: '', extra: '', note: '',
      url: null, spotify_embed_url: 'https://open.spotify.com/embed/track/x', youtube_id: null, domain: null,
      image_url: null, pinned: false, created_at: '2026-11-24T10:00:00Z',
    });
    expect(post.spotifyEmbedUrl).toBe('https://open.spotify.com/embed/track/x');
    expect(post.createdAt).toBe('2026-11-24T10:00:00Z');
    expect(post.url).toBeNull();
    expect(post.imageUrl).toBeNull();
    expect(post.pinned).toBe(false);
  });

  it('defaults missing optional strings to empty and nullable columns to null', () => {
    const post = rowToPost({ id: '1', slug: 's', category: 'arte', created_at: '2026-11-24T10:00:00Z' });
    expect(post.title).toBe('');
    expect(post.subtitle).toBe('');
    expect(post.extra).toBe('');
    expect(post.note).toBe('');
    expect(post.url).toBeNull();
    expect(post.youtubeId).toBeNull();
    expect(post.domain).toBeNull();
    expect(post.pinned).toBe(false);
  });
});

describe('fixture source', () => {
  it('has the 7 expected posts with fixed dates and no image data URIs', () => {
    expect(fixturePosts.map((p) => p.slug).sort()).toEqual([
      'actual-life-3',
      'architettura-brutalista-neon',
      'community-piccole-archivi-curati',
      'il-gusto-personale',
      'la-coscienza-di-zeno',
      'la-haine',
      'nights-frank-ocean',
    ]);
    for (const p of fixturePosts) {
      expect(p.imageUrl === null || p.imageUrl.startsWith('https://')).toBe(true);
      expect(new Date(p.createdAt).toISOString()).toBe(p.createdAt);
    }
    const actualLife = fixturePosts.find((p) => p.slug === 'actual-life-3')!;
    expect(actualLife.spotifyEmbedUrl).toBeNull();
    expect(actualLife.url).toBeNull();
    expect(actualLife.youtubeId).toBeNull();
    const nights = fixturePosts.find((p) => p.slug === 'nights-frank-ocean')!;
    expect(nights.spotifyEmbedUrl).toBe(
      'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0',
    );
  });

  it('lists pinned first, then newest first', async () => {
    vi.stubEnv('POSTS_SOURCE', 'fixture');
    const list = await getPostsSource().listPosts();
    expect(list).toHaveLength(7);
    expect(list[0].slug).toBe('la-haine');
    expect(list[0].pinned).toBe(true);
    const rest = list.slice(1);
    for (let i = 1; i < rest.length; i++) {
      expect(Date.parse(rest[i - 1].createdAt)).toBeGreaterThanOrEqual(Date.parse(rest[i].createdAt));
      expect(rest[i].pinned).toBe(false);
    }
  });

  it('finds by slug and returns null for unknown or malformed slugs', async () => {
    vi.stubEnv('POSTS_SOURCE', 'fixture');
    const source = getPostsSource();
    expect((await source.getPostBySlug('la-haine'))?.title).toContain('La Haine');
    expect(await source.getPostBySlug('nope')).toBeNull();
    expect(await source.getPostBySlug('Not A Slug!')).toBeNull();
  });
});

// Minimal fake of the Supabase query builder used by createSupabasePostsSource.
function fakeClient(result: { data: unknown; error: { message: string } | null }, calls: string[] = []): PostsClient {
  const builder: Record<string, unknown> = {};
  builder.select = (...a: unknown[]) => (calls.push(`select:${a.join(',')}`), builder);
  builder.order = (col: string, opts: { ascending: boolean }) => (calls.push(`order:${col}:${opts.ascending}`), builder);
  builder.eq = (col: string, val: string) => (calls.push(`eq:${col}:${val}`), builder);
  builder.maybeSingle = () => Promise.resolve(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return { from: (table: string) => (calls.push(`from:${table}`), builder) } as unknown as PostsClient;
}

describe('supabase source', () => {
  it('lists posts ordered pinned desc, created_at desc', async () => {
    const calls: string[] = [];
    const row = { id: '1', slug: 'a', category: 'film', created_at: '2026-11-24T10:00:00Z' };
    const source = createSupabasePostsSource(fakeClient({ data: [row], error: null }, calls));
    const list = await source.listPosts();
    expect(list.map((p) => p.slug)).toEqual(['a']);
    expect(calls).toContain('from:posts');
    expect(calls).toContain('order:pinned:false');
    expect(calls).toContain('order:created_at:false');
  });

  it('throws a generic error and logs the underlying one on list failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = createSupabasePostsSource(fakeClient({ data: null, error: { message: 'secret db detail' } }));
    await expect(source.listPosts()).rejects.toThrow('Could not load posts');
    await expect(source.listPosts()).rejects.not.toThrow(/secret/);
    expect(log).toHaveBeenCalled();
  });

  it('does not query for a malformed slug', async () => {
    const failing = {
      from() {
        throw new Error('client must not be called');
      },
    };
    const source = createSupabasePostsSource(failing);
    expect(await source.getPostBySlug('Not A Slug!')).toBeNull();
    expect(await source.getPostBySlug('')).toBeNull();
  });

  it('returns null for an unknown slug and the post for a known one', async () => {
    const none = createSupabasePostsSource(fakeClient({ data: null, error: null }));
    expect(await none.getPostBySlug('unknown')).toBeNull();
    const calls: string[] = [];
    const row = { id: '1', slug: 'known', category: 'film', created_at: '2026-11-24T10:00:00Z' };
    const some = createSupabasePostsSource(fakeClient({ data: row, error: null }, calls));
    expect((await some.getPostBySlug('known'))?.slug).toBe('known');
    expect(calls).toContain('eq:slug:known');
  });

  it('throws a generic error when getPostBySlug fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = createSupabasePostsSource(fakeClient({ data: null, error: { message: 'boom' } }));
    await expect(source.getPostBySlug('known')).rejects.toThrow('Could not load posts');
  });
});

describe('getPostsSource', () => {
  it('uses the fixture only when POSTS_SOURCE is exactly "fixture"', async () => {
    vi.stubEnv('POSTS_SOURCE', 'fixture');
    expect(await getPostsSource().listPosts()).toHaveLength(7);
    // Anything else selects supabase, which fails without credentials.
    vi.stubEnv('POSTS_SOURCE', 'Fixture');
    vi.stubEnv('PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', '');
    await expect(getPostsSource().listPosts()).rejects.toThrow('Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_ANON_KEY');
  });
});

describe('readEnv', () => {
  it('reads process.env first and returns undefined when unset', () => {
    vi.stubEnv('GM_TEST_VAR', 'from-process');
    expect(readEnv('GM_TEST_VAR')).toBe('from-process');
    expect(readEnv('GM_TEST_DEFINITELY_UNSET')).toBeUndefined();
  });
});

// Fresh module per test: createBrowserClient memoizes at module level.
async function freshSupabase() {
  vi.resetModules();
  return import('../../src/lib/supabase');
}

describe('supabase clients', () => {
  it('throw a clear error when env is missing', async () => {
    vi.stubEnv('PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', '');
    const { createServerClient, createBrowserClient } = await freshSupabase();
    expect(() => createServerClient()).toThrow('Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_ANON_KEY');
    expect(() => createBrowserClient()).toThrow('Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_ANON_KEY');
  });

  it('build clients when env is present', async () => {
    vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    const { createServerClient, createBrowserClient } = await freshSupabase();
    expect(typeof createServerClient().from).toBe('function');
    expect(typeof createBrowserClient().from).toBe('function');
  });

  it('memoizes the browser client but creates a server client per call', async () => {
    vi.stubEnv('PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
    const { createServerClient, createBrowserClient } = await freshSupabase();
    expect(createBrowserClient()).toBe(createBrowserClient());
    expect(createServerClient()).not.toBe(createServerClient());
  });
});
