import { readEnv } from './env';
import { fixturePosts } from './posts.fixture';
import { createServerClient } from './supabase';
import type { Category, Post } from './types';

export interface PostsSource {
  listPosts(): Promise<Post[]>;
  getPostBySlug(slug: string): Promise<Post | null>;
}

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function nullableStr(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function rowToPost(row: Record<string, unknown>): Post {
  return {
    id: str(row.id),
    slug: str(row.slug),
    category: row.category as Category,
    title: str(row.title),
    subtitle: str(row.subtitle),
    extra: str(row.extra),
    note: str(row.note),
    url: nullableStr(row.url),
    spotifyEmbedUrl: nullableStr(row.spotify_embed_url),
    youtubeId: nullableStr(row.youtube_id),
    domain: nullableStr(row.domain),
    imageUrl: nullableStr(row.image_url),
    pinned: row.pinned === true,
    createdAt: str(row.created_at),
  };
}

/** Pinned first, then newest first. */
function sortPosts(posts: Post[]): Post[] {
  return [...posts].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
}

// Minimal structural shape of the Supabase query builder we rely on,
// so the source can be unit-tested with a plain fake.
interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}
interface PostsQuery extends PromiseLike<QueryResult> {
  select(columns: string): PostsQuery;
  order(column: string, options: { ascending: boolean }): PostsQuery;
  eq(column: string, value: string): PostsQuery;
  maybeSingle(): PromiseLike<QueryResult>;
}
export interface PostsClient {
  from(table: string): PostsQuery;
}

function fail(error: { message: string }): never {
  console.error('Supabase error:', error.message);
  throw new Error('Could not load posts');
}

export function createSupabasePostsSource(client: PostsClient): PostsSource {
  return {
    async listPosts() {
      const { data, error } = await client
        .from('posts')
        .select('*')
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) fail(error);
      return ((data as Record<string, unknown>[] | null) ?? []).map(rowToPost);
    },
    async getPostBySlug(slug) {
      if (!SLUG_RE.test(slug)) return null;
      const { data, error } = await client.from('posts').select('*').eq('slug', slug).maybeSingle();
      if (error) fail(error);
      return data ? rowToPost(data as Record<string, unknown>) : null;
    },
  };
}

const fixtureSource: PostsSource = {
  async listPosts() {
    return sortPosts(fixturePosts);
  },
  async getPostBySlug(slug) {
    if (!SLUG_RE.test(slug)) return null;
    return fixturePosts.find((p) => p.slug === slug) ?? null;
  },
};

// The client is created per call so a missing config surfaces as a rejected
// promise from the call that needs it, not as a crash at import time.
// (The cast: supabase-js's builder types are deeper than our minimal PostsClient.)
const liveSource = (): PostsSource =>
  createSupabasePostsSource(createServerClient() as unknown as PostsClient);

const supabaseSource: PostsSource = {
  listPosts: async () => liveSource().listPosts(),
  getPostBySlug: async (slug) => liveSource().getPostBySlug(slug),
};

export function getPostsSource(): PostsSource {
  return readEnv('POSTS_SOURCE') === 'fixture' ? fixtureSource : supabaseSource;
}
