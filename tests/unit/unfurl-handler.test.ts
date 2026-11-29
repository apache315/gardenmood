import { describe, expect, it, vi } from 'vitest';
import { handleUnfurl } from '../../src/lib/unfurl-handler';
import { UnfurlError } from '../../src/lib/unfurl';
import type { UnfurlResult } from '../../src/lib/types';

const RESULT: UnfurlResult = {
  kind: 'article',
  suggestedCategory: 'articoli',
  title: 'T',
  subtitle: 'S',
  extra: '',
  imageUrl: null,
  spotifyEmbedUrl: null,
  youtubeId: null,
  domain: 'example.com',
};

function setup(opts: { user?: string | null; unfurlImpl?: (u: string) => Promise<UnfurlResult> } = {}) {
  const getUserId = vi.fn(async (_token: string) => (opts.user === undefined ? 'owner-1' : opts.user));
  const unfurl = vi.fn(opts.unfurlImpl ?? (async () => RESULT));
  return { getUserId, unfurl, deps: { getUserId, unfurl: unfurl as never } };
}

const req = (url: string | null, auth?: string) =>
  new Request(`https://site.test/api/unfurl${url === null ? '' : `?url=${encodeURIComponent(url)}`}`, {
    headers: auth ? { authorization: auth } : {},
  });

async function expectJson(res: Response, status: number, body: unknown) {
  expect(res.status).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(await res.json()).toEqual(body);
}

describe('handleUnfurl', () => {
  it('401 without Authorization header and never calls unfurl', async () => {
    const { deps, unfurl, getUserId } = setup();
    await expectJson(await handleUnfurl(req('https://example.com/'), deps), 401, { error: 'unauthorized' });
    expect(unfurl).not.toHaveBeenCalled();
    expect(getUserId).not.toHaveBeenCalled();
  });

  it('401 on a malformed Authorization header', async () => {
    for (const auth of ['Basic abc', 'Bearer', 'Bearer ', 'abc', 'Bearer a b']) {
      const { deps, unfurl } = setup();
      await expectJson(await handleUnfurl(req('https://example.com/', auth), deps), 401, { error: 'unauthorized' });
      expect(unfurl).not.toHaveBeenCalled();
    }
  });

  it('401 when the token does not resolve to a user, without saying why', async () => {
    const { deps, unfurl, getUserId } = setup({ user: null });
    await expectJson(await handleUnfurl(req('https://example.com/', 'Bearer bad'), deps), 401, { error: 'unauthorized' });
    expect(getUserId).toHaveBeenCalledWith('bad');
    expect(unfurl).not.toHaveBeenCalled();
  });

  it('checks authentication before validating the url', async () => {
    const { deps, unfurl } = setup();
    await expectJson(await handleUnfurl(req('not a url'), deps), 401, { error: 'unauthorized' });
    await expectJson(await handleUnfurl(req(null), deps), 401, { error: 'unauthorized' });
    expect(unfurl).not.toHaveBeenCalled();
  });

  it('400 invalid-url when the url param is missing or empty', async () => {
    const { deps, unfurl } = setup();
    await expectJson(await handleUnfurl(req(null, 'Bearer t'), deps), 400, { error: 'invalid-url' });
    await expectJson(await handleUnfurl(req('', 'Bearer t'), deps), 400, { error: 'invalid-url' });
    expect(unfurl).not.toHaveBeenCalled();
  });

  it('400 invalid-url when unfurl rejects the url', async () => {
    const { deps } = setup({ unfurlImpl: async () => { throw new UnfurlError('invalid-url'); } });
    await expectJson(await handleUnfurl(req('nope', 'Bearer t'), deps), 400, { error: 'invalid-url' });
  });

  it('400 private-host for a private address', async () => {
    const { deps } = setup({ unfurlImpl: async () => { throw new UnfurlError('private-host'); } });
    await expectJson(await handleUnfurl(req('http://192.168.1.1/x', 'Bearer t'), deps), 400, { error: 'private-host' });
  });

  it('200 with the result and no-store, accepting a case-insensitive scheme', async () => {
    const { deps, unfurl } = setup();
    await expectJson(await handleUnfurl(req('https://example.com/a', 'bearer tok'), deps), 200, RESULT);
    expect(unfurl).toHaveBeenCalledWith('https://example.com/a');
  });

  it('500 server-error without leaking the message on an unexpected throw', async () => {
    const { deps } = setup({ unfurlImpl: async () => { throw new Error('secret internal detail'); } });
    const res = await handleUnfurl(req('https://example.com/', 'Bearer t'), deps);
    await expectJson(res, 500, { error: 'server-error' });
  });

  it('500 when the auth lookup itself throws', async () => {
    const deps = { getUserId: async () => { throw new Error('db down'); }, unfurl: vi.fn() as never };
    const res = await handleUnfurl(req('https://example.com/', 'Bearer t'), deps);
    await expectJson(res, 500, { error: 'server-error' });
  });
});
