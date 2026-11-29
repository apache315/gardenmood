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

/**
 * The write matched no row although no error came back: PostgREST answers
 * 204/[] when RLS filters every row (a non-owner, or a wrong owner UUID in the
 * policies). Logging in again would not help, so this is not a session error.
 */
export class NotPermittedError extends Error {
  constructor() {
    super('Operazione non riuscita: accesso non valido o non permesso');
    this.name = 'NotPermittedError';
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
  neq(column: string, value: unknown): Query;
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
const CATEGORIES: readonly Category[] = ['musica', 'film', 'arte', 'articoli', 'pensieri', 'libri'];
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

/**
 * Best effort, run AFTER the target is pinned: at worst two posts stay
 * pinned, never zero. 0 rows is normal here (nothing else was pinned).
 */
async function clearOtherPins(client: AdminClient, keepId: string): Promise<void> {
  try {
    const { error, status } = await client.from('posts').update({ pinned: false }).eq('pinned', true).neq('id', keepId);
    if (error) console.error('Supabase error code:', error.code ?? status ?? 'unknown');
  } catch {
    console.error('Supabase error code:', 'clear pins failed');
  }
}

/** A targeted write must report the row it touched; none means RLS filtered it. */
function requireRows(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) {
    console.error('Supabase write matched no row');
    throw new NotPermittedError();
  }
}

export async function createPost(client: AdminClient, input: NewPostInput, now: Date): Promise<Post> {
  const row = toRow(input);
  const slugSource = String(row.title || row.note || row.domain || 'post');

  for (let attempt = 0; attempt <= MAX_SLUG_RETRIES; attempt++) {
    // The slug suffix is 4 base-36 chars of the time: a retry shifts the clock
    // by a random amount so it does not hit the same suffix again.
    const when = attempt === 0 ? now : new Date(now.getTime() + 1 + Math.floor(Math.random() * 1_000_000));
    const payload = { slug: makeSlug(slugSource, when), ...row };
    const { data, error, status } = await client.from('posts').insert(payload).select().single();
    if (!error) {
      const post = rowToPost(data as Record<string, unknown>);
      if (post.pinned) await clearOtherPins(client, post.id);
      return post;
    }
    if (error.code !== '23505') fail(error, status, 'Could not save the post');
  }
  console.error('Supabase error code:', '23505');
  throw new Error('Could not save the post');
}

export async function listRecentPosts(client: AdminClient, limit = 20): Promise<Post[]> {
  const { data, error, status } = await client
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, status, 'Could not load the posts');
  return ((data as Record<string, unknown>[] | null) ?? []).map(rowToPost);
}

/** The text fields the owner can change on an existing post. */
export interface PostPatch {
  category: Category;
  title: string;
  subtitle: string;
  extra: string;
  note: string;
}

/**
 * Edits the visible text of a post. The slug (its public address), link, image,
 * embed and pin are deliberately left alone: changing them could break links
 * already shared or leave an embed pointing at something else.
 */
export async function updatePost(client: AdminClient, id: string, patch: PostPatch): Promise<Post> {
  if (!CATEGORIES.includes(patch.category)) throw new Error('Categoria non valida');
  const title = text(patch.title);
  const note = text(patch.note);
  if (!title && !note) throw new Error('Titolo o testo richiesto');

  const row = {
    category: patch.category,
    title,
    subtitle: text(patch.subtitle),
    extra: text(patch.extra),
    note,
  };
  const { data, error, status } = await client.from('posts').update(row).eq('id', id).select('*');
  if (error) fail(error, status, 'Could not update the post');
  requireRows(data);
  return rowToPost((data as Record<string, unknown>[])[0]);
}

export async function setPinned(client: AdminClient, id: string, pinned: boolean): Promise<void> {
  // One post at a time is "in evidenza": pin this one, then unpin the others.
  const { data, error, status } = await client.from('posts').update({ pinned }).eq('id', id).select('id');
  if (error) fail(error, status, 'Could not update the post');
  requireRows(data);
  if (pinned) await clearOtherPins(client, id);
}

export async function deletePost(client: AdminClient, post: Post): Promise<void> {
  const { data, error, status } = await client.from('posts').delete().eq('id', post.id).select('id');
  if (error) fail(error, status, 'Could not delete the post');
  requireRows(data);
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
