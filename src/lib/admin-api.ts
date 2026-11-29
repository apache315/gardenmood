// Browser-side writes for the owner console. The Supabase client is passed in
// (anon key + the owner's session; RLS is the real gate), so every function is
// unit-testable with a plain fake.
// Never log payloads, tokens or raw database messages: only error codes.

import { isAllowedEmbedSrc } from './embeds';
import { isValidUrl } from './links';
import { rowToPost } from './posts';
import { makeSlug } from './slug';
import type { Category, NewPostInput, Post } from './types';

export class SessionExpiredError extends Error {
  constructor() {
    super('Session expired');
    this.name = 'SessionExpiredError';
  }
}

// ---- Minimal structural shape of the supabase-js client we use -------------

interface DbError {
  code?: string;
  message?: string;
}
interface DbResult {
  data: unknown;
  error: DbError | null;
  status?: number;
}
interface Query extends PromiseLike<DbResult> {
  select(columns?: string): Query;
  insert(values: Record<string, unknown>): Query;
  update(values: Record<string, unknown>): Query;
  delete(): Query;
  eq(column: string, value: unknown): Query;
  order(column: string, options: { ascending: boolean }): Query;
  limit(count: number): Query;
  single(): Query;
}
interface StorageError {
  message?: string;
  status?: number;
  statusCode?: string;
}
interface Bucket {
  upload(
    path: string,
    body: Blob,
    options: { contentType: string; upsert: boolean; cacheControl?: string },
  ): Promise<{ data: unknown; error: StorageError | null }>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
  remove(paths: string[]): Promise<{ data: unknown; error: StorageError | null }>;
}
export interface AdminClient {
  from(table: 'posts'): Query;
  storage: { from(bucket: string): Bucket };
}

// ---- Constants ---------------------------------------------------------------

const BUCKET = 'post-images';
const CATEGORIES: readonly Category[] = ['musica', 'film', 'arte', 'articoli', 'pensieri'];
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const EXTENSIONS: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
// Only object paths this console creates (YYYY/<uuid>.<ext>) are ever removed.
const OWN_OBJECT_PATH = /^\d{4}\/[A-Za-z0-9-]+\.(webp|jpg|png)$/;
const MAX_SLUG_RETRIES = 3;

// ---- Error mapping -----------------------------------------------------------

function isSessionError(error: DbError | StorageError, status?: number): boolean {
  const code = 'code' in error ? error.code : undefined;
  const statusCode = 'statusCode' in error ? error.statusCode : undefined;
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    code === 'PGRST303' ||
    status === 401 ||
    status === 403 ||
    statusCode === '401' ||
    statusCode === '403' ||
    /jwt expired|row-level security/i.test(error.message ?? '')
  );
}

function fail(error: DbError, status: number | undefined, message: string): never {
  console.error('Supabase error code:', error.code ?? status ?? 'unknown');
  if (isSessionError(error, status)) throw new SessionExpiredError();
  throw new Error(message);
}

// ---- Normalisation (so the DB CHECKs cannot reject valid input) -------------

function text(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeUrl(value: string | null): string | null {
  const v = text(value);
  return v && isValidUrl(v) ? new URL(v).href : null;
}

function normalizeDomain(value: string | null, url: string | null): string | null {
  const raw = text(value) || (url ? new URL(url).hostname : '');
  if (!raw) return null;
  try {
    const host = new URL(`https://${raw}`).hostname.toLowerCase().replace(/^www\./, '');
    return host || null;
  } catch {
    return null;
  }
}

function toRow(input: NewPostInput): Record<string, unknown> {
  if (!CATEGORIES.includes(input.category)) throw new Error('Categoria non valida');

  const url = normalizeUrl(input.url);
  const domain = normalizeDomain(input.domain, url);
  const note = text(input.note);
  let title = text(input.title);
  if (!title && !note) {
    if (!url) throw new Error('Titolo o testo richiesto');
    // The has_content CHECK needs a title or a note: a bare link is named by its site.
    title = domain ?? new URL(url).hostname;
  }

  const imageUrl = text(input.imageUrl);
  const youtubeId = text(input.youtubeId);
  const spotify = text(input.spotifyEmbedUrl);

  return {
    category: input.category,
    title,
    subtitle: text(input.subtitle),
    extra: text(input.extra),
    note,
    url,
    spotify_embed_url: spotify && isAllowedEmbedSrc('spotify', spotify) ? spotify : null,
    youtube_id: YOUTUBE_ID.test(youtubeId) ? youtubeId : null,
    domain,
    image_url: imageUrl.startsWith('https://') ? imageUrl : null,
    pinned: input.pinned === true,
  };
}

// ---- Posts -------------------------------------------------------------------

async function clearPins(client: AdminClient): Promise<void> {
  const { error, status } = await client.from('posts').update({ pinned: false }).eq('pinned', true);
  if (error) fail(error, status, 'Could not save the post');
}

export async function createPost(client: AdminClient, input: NewPostInput, now: Date): Promise<Post> {
  const row = toRow(input);
  const slugSource = String(row.title || row.note || row.domain || 'post');

  if (row.pinned) await clearPins(client);

  for (let attempt = 0; attempt <= MAX_SLUG_RETRIES; attempt++) {
    // The slug suffix is 4 base-36 chars of the time: a retry shifts the clock
    // by a random amount so it does not hit the same suffix again.
    const when = attempt === 0 ? now : new Date(now.getTime() + 1 + Math.floor(Math.random() * 1_000_000));
    const payload = { slug: makeSlug(slugSource, when), ...row };
    const { data, error, status } = await client.from('posts').insert(payload).select().single();
    if (!error) return rowToPost(data as Record<string, unknown>);
    if (error.code !== '23505') fail(error, status, 'Could not save the post');
  }
  console.error('Supabase error code:', '23505');
  throw new Error('Could not save the post');
}

export async function listRecentPosts(client: AdminClient): Promise<Post[]> {
  const { data, error, status } = await client
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) fail(error, status, 'Could not load the posts');
  return ((data as Record<string, unknown>[] | null) ?? []).map(rowToPost);
}

export async function setPinned(client: AdminClient, id: string, pinned: boolean): Promise<void> {
  // One post at a time is "in evidenza": pinning one unpins the others.
  if (pinned) await clearPins(client);
  const { error, status } = await client.from('posts').update({ pinned }).eq('id', id);
  if (error) fail(error, status, 'Could not update the post');
}

export async function deletePost(client: AdminClient, post: Post): Promise<void> {
  const { error, status } = await client.from('posts').delete().eq('id', post.id);
  if (error) fail(error, status, 'Could not delete the post');
  if (post.imageUrl) await removeUploadedImage(client, post.imageUrl);
}

// ---- Images ------------------------------------------------------------------

export async function uploadImage(client: AdminClient, blob: Blob, now: Date): Promise<string> {
  const ext = EXTENSIONS[blob.type];
  if (!ext) throw new Error('Formato non supportato');

  const path = `${now.getUTCFullYear()}/${crypto.randomUUID()}.${ext}`;
  const bucket = client.storage.from(BUCKET);
  const { error } = await bucket.upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: '31536000' });
  if (error) {
    console.error('Storage error status:', error.statusCode ?? error.status ?? 'unknown');
    if (isSessionError(error, error.status)) throw new SessionExpiredError();
    throw new Error('Could not upload the image');
  }

  const url = bucket.getPublicUrl(path).data.publicUrl;
  if (!url.startsWith('https://')) throw new Error('Could not upload the image');
  return url;
}

/**
 * Best-effort removal of an object this console uploaded to this project's
 * bucket. Anything else (external images, other projects, odd paths) is left
 * alone, and a failure never throws.
 */
export async function removeUploadedImage(client: AdminClient, imageUrl: string): Promise<void> {
  try {
    const bucket = client.storage.from(BUCKET);
    const prefix = bucket.getPublicUrl('').data.publicUrl;
    if (!imageUrl.startsWith(prefix)) return;
    const path = decodeURI(imageUrl.slice(prefix.length));
    if (!OWN_OBJECT_PATH.test(path)) return;
    const { error } = await bucket.remove([path]);
    if (error) console.error('Storage error status:', error.statusCode ?? error.status ?? 'unknown');
  } catch {
    console.error('Storage error status:', 'remove failed');
  }
}
