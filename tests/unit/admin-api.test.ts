import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotPermittedError,
  SessionExpiredError,
  createPost,
  deletePost,
  listRecentPosts,
  removeUploadedImage,
  setPinned,
  updatePost,
  uploadImage,
  type AdminClient,
} from '../../src/lib/admin-api';
import type { NewPostInput, Post } from '../../src/lib/types';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PROJECT = 'https://example-project.supabase.co';
const PUBLIC_PREFIX = `${PROJECT}/storage/v1/object/public/post-images/`;
const NOW = new Date('2026-11-29T10:00:00Z');

type Call = { table: string; ops: Array<[string, ...unknown[]]> };
type Response = { data?: unknown; error?: unknown; status?: number };

/**
 * Records every query-builder chain and answers each awaited chain with the
 * next queued response. Storage calls are recorded the same way.
 */
function fakeClient(responses: Response[] = [], storage: { upload?: Response; remove?: Response } = {}) {
  const calls: Call[] = [];
  const storageCalls: Array<[string, ...unknown[]]> = [];
  const queue = [...responses];

  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      for (const op of ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'order', 'limit', 'single']) {
        builder[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args]);
          return builder;
        };
      }
      builder.then = (resolve: (r: unknown) => unknown, reject: (e: unknown) => unknown) => {
        // Default: success; an insert echoes its payload back as the inserted row.
        const insert = call.ops.find(([op]) => op === 'insert');
        // A targeted update/delete with .select('id') returns the affected rows.
        const targeted =
          call.ops.some(([op]) => op === 'update' || op === 'delete') && call.ops.some(([op]) => op === 'select');
        const data = insert ? insertedRow(insert[1] as Record<string, unknown>) : targeted ? [{ id: 'p1' }] : null;
        const next = queue.shift() ?? {};
        return Promise.resolve({ data, error: null, status: 200, ...next }).then(resolve, reject);
      };
      return builder;
    },
    storage: {
      from(bucket: string) {
        return {
          async upload(path: string, body: unknown, options: unknown) {
            storageCalls.push(['upload', bucket, path, body, options]);
            return { data: { path }, error: null, ...storage.upload };
          },
          getPublicUrl(path: string) {
            return { data: { publicUrl: encodeURI(`${PROJECT}/storage/v1/object/public/${bucket}/${path}`) } };
          },
          async remove(paths: string[]) {
            storageCalls.push(['remove', bucket, paths]);
            return { data: [], error: null, ...storage.remove };
          },
        };
      },
    },
  };
  return { client: client as unknown as AdminClient, calls, storageCalls };
}

function input(overrides: Partial<NewPostInput> = {}): NewPostInput {
  return {
    category: 'pensieri',
    title: '',
    subtitle: '',
    extra: '',
    note: '',
    url: null,
    spotifyEmbedUrl: null,
    youtubeId: null,
    domain: null,
    imageUrl: null,
    ...overrides,
  };
}

function insertedRow(payload: Record<string, unknown>) {
  return { id: 'new-id', created_at: '2026-11-29T10:00:00Z', ...payload };
}

function insertPayload(call: Call | undefined): Record<string, unknown> {
  const insert = call?.ops.find(([op]) => op === 'insert');
  if (!insert) throw new Error('no insert recorded');
  return insert[1] as Record<string, unknown>;
}

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: 'p1',
    slug: 'nights-ab12',
    category: 'arte',
    title: 'Nights',
    subtitle: '',
    extra: '',
    note: '',
    url: null,
    spotifyEmbedUrl: null,
    youtubeId: null,
    domain: null,
    imageUrl: null,
    pinned: false,
    createdAt: '2026-11-29T10:00:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('createPost', () => {
  it('rejects with SessionExpiredError when RLS denies the insert (42501)', async () => {
    const { client } = fakeClient([{ error: { code: '42501', message: 'new row violates row-level security' } }]);
    await expect(createPost(client, input({ note: 'ciao' }), NOW)).rejects.toBeInstanceOf(SessionExpiredError);
  });

  it.each([
    [{ error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }],
    [{ error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 }],
    [{ error: { code: '', message: 'whatever' }, status: 403 }],
    [{ error: { message: 'JWT expired' }, status: 400 }],
  ])('treats %j as an expired session', async (response) => {
    const { client } = fakeClient([response]);
    await expect(createPost(client, input({ note: 'ciao' }), NOW)).rejects.toBeInstanceOf(SessionExpiredError);
  });

  it('hides other database errors behind a generic message and logs only the code', async () => {
    const { client } = fakeClient([{ error: { code: '23514', message: 'secret detail about the schema' }, status: 400 }]);
    const err = await createPost(client, input({ note: 'ciao' }), NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(SessionExpiredError);
    expect((err as Error).message).toBe('Could not save the post');
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('23514');
    expect(logged).not.toContain('secret detail');
  });

  it('builds the slug from the note when there is no title', async () => {
    const { client, calls } = fakeClient();
    await createPost(client, input({ title: '', note: 'ciao mondo' }), NOW);
    const slug = insertPayload(calls[0]).slug as string;
    expect(slug.startsWith('ciao-mondo-')).toBe(true);
    expect(slug).toMatch(SLUG_RE);
  });

  it('sends a snake_case payload with trimmed strings and returns the mapped row', async () => {
    const { client, calls } = fakeClient();
    const created = await createPost(
      client,
      input({
        category: 'musica',
        title: '  Nights  ',
        subtitle: ' Frank Ocean ',
        extra: ' 5/5 ',
        note: ' bella ',
        url: '  https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ  ',
        spotifyEmbedUrl: 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0',
        domain: 'WWW.Open.Spotify.com',
        imageUrl: 'https://i.scdn.co/image/abc',
      }),
      NOW,
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].table).toBe('posts');
    expect(calls[0].ops.map(([op]) => op)).toEqual(['insert', 'select', 'single']);
    const payload = insertPayload(calls[0]);
    expect(payload).toEqual({
      slug: expect.stringMatching(/^nights-[a-z0-9]{1,4}$/),
      category: 'musica',
      title: 'Nights',
      subtitle: 'Frank Ocean',
      extra: '5/5',
      note: 'bella',
      url: 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ',
      spotify_embed_url: 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0',
      youtube_id: null,
      domain: 'open.spotify.com',
      image_url: 'https://i.scdn.co/image/abc',
      pinned: false,
    });
    expect(created).toMatchObject({
      id: 'new-id',
      title: 'Nights',
      spotifyEmbedUrl: payload.spotify_embed_url,
      createdAt: '2026-11-29T10:00:00Z',
    });
  });

  it('nulls out values the database CHECKs would reject', async () => {
    const { client, calls } = fakeClient();
    await createPost(
      client,
      input({
        note: 'x',
        url: 'javascript:alert(1)',
        imageUrl: 'http://insecure.example/a.png',
        youtubeId: 'short',
        spotifyEmbedUrl: 'https://evil.example/embed/track/x',
        domain: '',
      }),
      NOW,
    );
    const payload = insertPayload(calls[0]);
    expect(payload.url).toBeNull();
    expect(payload.image_url).toBeNull();
    expect(payload.youtube_id).toBeNull();
    expect(payload.spotify_embed_url).toBeNull();
    expect(payload.domain).toBeNull();
  });

  it('keeps a valid 11-char YouTube id and derives the domain from the url when missing', async () => {
    const { client, calls } = fakeClient();
    await createPost(
      client,
      input({ category: 'film', title: 'Clip', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', youtubeId: 'dQw4w9WgXcQ' }),
      NOW,
    );
    const payload = insertPayload(calls[0]);
    expect(payload.youtube_id).toBe('dQw4w9WgXcQ');
    expect(payload.domain).toBe('youtube.com');
  });

  it('rejects before sending when title, note and url are all empty', async () => {
    const { client, calls } = fakeClient();
    await expect(createPost(client, input({ title: '  ', note: ' ' }), NOW)).rejects.toThrow('Titolo o testo richiesto');
    expect(calls).toHaveLength(0);
  });

  it('uses the domain as the title for a bare link so the has_content CHECK passes', async () => {
    const { client, calls } = fakeClient();
    await createPost(client, input({ category: 'articoli', url: 'https://www.example.com/a' }), NOW);
    const payload = insertPayload(calls[0]);
    expect(payload.title).toBe('example.com');
    expect(payload.slug as string).toMatch(/^example-com-/);
  });

  it('rejects an unknown category before sending', async () => {
    const { client, calls } = fakeClient();
    await expect(
      createPost(client, input({ category: 'video' as NewPostInput['category'], note: 'x' }), NOW),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('retries with a fresh slug on a unique violation', async () => {
    const { client, calls } = fakeClient([{ error: { code: '23505', message: 'duplicate key' }, status: 409 }]);
    await createPost(client, input({ note: 'ciao mondo' }), NOW);
    expect(calls).toHaveLength(2);
    const first = insertPayload(calls[0]).slug as string;
    const second = insertPayload(calls[1]).slug as string;
    expect(second).not.toBe(first);
    expect(second).toMatch(/^ciao-mondo-/);
    expect(second).toMatch(SLUG_RE);
  });

  it('gives up after 3 retries with a normal error', async () => {
    const dup = { error: { code: '23505', message: 'duplicate key' }, status: 409 };
    const { client, calls } = fakeClient([dup, dup, dup, dup, dup]);
    const err = await createPost(client, input({ note: 'ciao' }), NOW).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(SessionExpiredError);
    expect(calls).toHaveLength(4);
  });

  it('inserts a pinned post first, then clears the other pins', async () => {
    const { client, calls } = fakeClient();
    const created = await createPost(client, input({ note: 'ciao', pinned: true }), NOW);
    expect(calls).toHaveLength(2);
    expect(insertPayload(calls[0]).pinned).toBe(true);
    expect(calls[1].ops).toEqual([
      ['update', { pinned: false }],
      ['eq', 'pinned', true],
      ['neq', 'id', created.id],
    ]);
  });

  it('still publishes when clearing the other pins fails, logging only the code', async () => {
    const { client, calls } = fakeClient([{}, { error: { code: '42501', message: 'secret rls detail' } }]);
    await expect(createPost(client, input({ note: 'ciao', pinned: true }), NOW)).resolves.toMatchObject({ pinned: true });
    expect(calls).toHaveLength(2);
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain('42501');
    expect(logged).not.toContain('secret rls detail');
  });
});

describe('uploadImage', () => {
  it('uploads a webp under YYYY/<uuid>.webp and returns the public URL', async () => {
    const { client, storageCalls } = fakeClient();
    const blob = new Blob(['x'], { type: 'image/webp' });
    const url = await uploadImage(client, blob, NOW);

    const [op, bucket, path, body, options] = storageCalls[0];
    expect(op).toBe('upload');
    expect(bucket).toBe('post-images');
    expect(path).toMatch(/^2026\/[0-9a-f-]{36}\.webp$/);
    expect(body).toBe(blob);
    expect(options).toMatchObject({ contentType: 'image/webp', upsert: false });
    expect(url).toBe(`${PUBLIC_PREFIX}${path as string}`);
  });

  it('uses .jpg for a JPEG fallback blob', async () => {
    const { client, storageCalls } = fakeClient();
    await uploadImage(client, new Blob(['x'], { type: 'image/jpeg' }), NOW);
    expect(storageCalls[0][2]).toMatch(/\.jpg$/);
  });

  it('refuses a type the bucket does not accept', async () => {
    const { client, storageCalls } = fakeClient();
    await expect(uploadImage(client, new Blob(['x'], { type: 'image/gif' }), NOW)).rejects.toThrow(
      'Formato non supportato',
    );
    expect(storageCalls).toHaveLength(0);
  });

  it('maps a storage auth failure to SessionExpiredError', async () => {
    const { client } = fakeClient([], {
      upload: { data: null, error: { message: 'new row violates row-level security policy', status: 403, statusCode: '403' } },
    });
    await expect(uploadImage(client, new Blob(['x'], { type: 'image/webp' }), NOW)).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
  });

  it('maps other storage failures to a generic error', async () => {
    const { client } = fakeClient([], {
      upload: { data: null, error: { message: 'payload too large', status: 413, statusCode: '413' } },
    });
    await expect(uploadImage(client, new Blob(['x'], { type: 'image/webp' }), NOW)).rejects.toThrow(
      'Could not upload the image',
    );
  });
});

describe('deletePost', () => {
  it('deletes the row, then the bucket image', async () => {
    const { client, calls, storageCalls } = fakeClient();
    await deletePost(client, post({ imageUrl: `${PUBLIC_PREFIX}2026/0b6f2f7e-3a1c-4c39-9a57-2f7c9d1e4b10.webp` }));
    expect(calls[0].ops).toEqual([['delete'], ['eq', 'id', 'p1'], ['select', 'id']]);
    expect(storageCalls).toEqual([['remove', 'post-images', ['2026/0b6f2f7e-3a1c-4c39-9a57-2f7c9d1e4b10.webp']]]);
  });

  it('leaves external images alone', async () => {
    const { client, storageCalls } = fakeClient();
    await deletePost(client, post({ imageUrl: 'https://i.scdn.co/image/abc' }));
    await deletePost(client, post({ imageUrl: 'https://other-project.supabase.co/storage/v1/object/public/post-images/2026/a.webp' }));
    expect(storageCalls).toHaveLength(0);
  });

  it('does not fail when the image removal fails', async () => {
    const { client } = fakeClient([], { remove: { error: { message: 'boom', status: 500 } } });
    await expect(deletePost(client, post({ imageUrl: `${PUBLIC_PREFIX}2026/abc.webp` }))).resolves.toBeUndefined();
  });

  it('reports a delete that RLS filtered (0 rows) as not permitted and keeps the image', async () => {
    const { client, storageCalls } = fakeClient([{ data: [] }]);
    await expect(deletePost(client, post({ imageUrl: `${PUBLIC_PREFIX}2026/abc.webp` }))).rejects.toBeInstanceOf(
      NotPermittedError,
    );
    expect(storageCalls).toHaveLength(0);
  });

  it('does not touch the image when the row delete fails', async () => {
    const { client, storageCalls } = fakeClient([{ error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }]);
    await expect(deletePost(client, post({ imageUrl: `${PUBLIC_PREFIX}2026/abc.webp` }))).rejects.toBeInstanceOf(
      SessionExpiredError,
    );
    expect(storageCalls).toHaveLength(0);
  });
});

describe('removeUploadedImage', () => {
  it('refuses paths that try to escape the bucket prefix', async () => {
    const { client, storageCalls } = fakeClient();
    await removeUploadedImage(client, `${PUBLIC_PREFIX}../other-bucket/x.webp`);
    await removeUploadedImage(client, `${PUBLIC_PREFIX}`);
    expect(storageCalls).toHaveLength(0);
  });
});

describe('setPinned', () => {
  it('pins the target first, then clears the other pins', async () => {
    const { client, calls } = fakeClient();
    await setPinned(client, 'p1', true);
    expect(calls.map((c) => c.ops)).toEqual([
      [
        ['update', { pinned: true }],
        ['eq', 'id', 'p1'],
        ['select', 'id'],
      ],
      [
        ['update', { pinned: false }],
        ['eq', 'pinned', true],
        ['neq', 'id', 'p1'],
      ],
    ]);
  });

  it('unpins a single post', async () => {
    const { client, calls } = fakeClient();
    await setPinned(client, 'p1', false);
    expect(calls.map((c) => c.ops)).toEqual([
      [
        ['update', { pinned: false }],
        ['eq', 'id', 'p1'],
        ['select', 'id'],
      ],
    ]);
  });

  it('reports a pin that RLS filtered (0 rows) as not permitted and clears nothing', async () => {
    const { client, calls } = fakeClient([{ data: [] }]);
    const err = await setPinned(client, 'p1', true).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotPermittedError);
    expect((err as Error).message).toBe('Operazione non riuscita: accesso non valido o non permesso');
    expect(calls).toHaveLength(1);
  });

  it('does not fail when clearing the other pins fails', async () => {
    const { client } = fakeClient([{}, { error: { code: 'XX000', message: 'boom' } }]);
    await expect(setPinned(client, 'p1', true)).resolves.toBeUndefined();
  });

  it('maps RLS denial to SessionExpiredError', async () => {
    const { client } = fakeClient([{ error: { code: '42501', message: 'rls' } }]);
    await expect(setPinned(client, 'p1', false)).rejects.toBeInstanceOf(SessionExpiredError);
  });
});

describe('listRecentPosts', () => {
  it('selects the last 20 posts newest first and maps them', async () => {
    const { client, calls } = fakeClient([
      { data: [{ id: 'a', slug: 'a-1', category: 'arte', title: 'A', created_at: '2026-11-29T10:00:00Z' }] },
    ]);
    const posts = await listRecentPosts(client);
    expect(calls[0].ops).toEqual([
      ['select', '*'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 20],
    ]);
    expect(posts[0]).toMatchObject({ id: 'a', slug: 'a-1', title: 'A', createdAt: '2026-11-29T10:00:00Z' });
  });
});

describe('listRecentPosts with a limit', () => {
  it('asks for as many posts as requested (default 20)', async () => {
    const { client, calls } = fakeClient([{ data: [] }]);
    await listRecentPosts(client, 40);
    expect(calls[0].ops).toContainEqual(['limit', 40]);
  });
});

describe('updatePost', () => {
  const ROW = {
    id: 'p1',
    slug: 'il-piacere',
    category: 'libri',
    title: 'Il piacere',
    subtitle: "Gabriele D'Annunzio",
    created_at: '2026-11-29T10:00:00Z',
  };

  it('updates only the editable text fields, trimmed, targeted by id, and returns the post', async () => {
    const { client, calls } = fakeClient([{ data: [ROW] }]);
    const post = await updatePost(client, 'p1', {
      category: 'libri',
      title: '  Il piacere ',
      subtitle: "Gabriele D'Annunzio ",
      extra: ' 1889 ',
      note: ' Mi ha colpito. ',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].ops).toEqual([
      ['update', { category: 'libri', title: 'Il piacere', subtitle: "Gabriele D'Annunzio", extra: '1889', note: 'Mi ha colpito.' }],
      ['eq', 'id', 'p1'],
      ['select', '*'],
    ]);
    expect(post).toMatchObject({ id: 'p1', slug: 'il-piacere', category: 'libri' });
  });

  it('never touches the slug, link, image, embed or pin', async () => {
    const { client, calls } = fakeClient([{ data: [ROW] }]);
    await updatePost(client, 'p1', { category: 'film', title: 'X', subtitle: '', extra: '', note: '' });
    const sent = calls[0].ops[0][1] as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(['category', 'extra', 'note', 'subtitle', 'title']);
  });

  it('accepts an empty title when there is a note', async () => {
    const { client } = fakeClient([{ data: [ROW] }]);
    await expect(
      updatePost(client, 'p1', { category: 'pensieri', title: '', subtitle: '', extra: '', note: 'Solo un pensiero' }),
    ).resolves.toBeDefined();
  });

  it('rejects, without calling the database, a post left with no title and no note', async () => {
    const { client, calls } = fakeClient();
    await expect(
      updatePost(client, 'p1', { category: 'film', title: '  ', subtitle: 'x', extra: '', note: ' ' }),
    ).rejects.toThrow('Titolo o testo richiesto');
    expect(calls).toHaveLength(0);
  });

  it('rejects an unknown category without calling the database', async () => {
    const { client, calls } = fakeClient();
    await expect(
      updatePost(client, 'p1', { category: 'zzz' as never, title: 'X', subtitle: '', extra: '', note: '' }),
    ).rejects.toThrow('Categoria non valida');
    expect(calls).toHaveLength(0);
  });

  it('reports an edit that RLS filtered (0 rows) as not permitted', async () => {
    const { client } = fakeClient([{ data: [] }]);
    const err = await updatePost(client, 'p1', { category: 'film', title: 'X', subtitle: '', extra: '', note: '' }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(NotPermittedError);
  });

  it('maps an RLS error to SessionExpiredError and other errors to a generic one', async () => {
    const patch = { category: 'film' as const, title: 'X', subtitle: '', extra: '', note: '' };
    const expired = fakeClient([{ error: { code: '42501', message: 'rls' } }]);
    await expect(updatePost(expired.client, 'p1', patch)).rejects.toBeInstanceOf(SessionExpiredError);
    const broken = fakeClient([{ error: { code: 'XX000', message: 'connection string secret' } }]);
    const err = await updatePost(broken.client, 'p1', patch).catch((e: unknown) => e);
    expect((err as Error).message).toBe('Could not update the post');
  });
});
