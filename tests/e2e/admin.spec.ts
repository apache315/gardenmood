import { test, expect, type Page, type Request, type Route } from '@playwright/test';

// Every Supabase call is intercepted: nothing here touches a real project.
// The credentials are obviously fake and only exist inside these mocks.
const EMAIL = 'owner@example.test';
const PASSWORD = 'test-password-not-real';
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const USER = { id: '00000000-0000-0000-0000-000000000001', email: EMAIL, aud: 'authenticated', role: 'authenticated' };

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
// JWT-shaped but unsigned: the mocks never verify it.
const ACCESS_TOKEN = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
  sub: USER.id,
  role: 'authenticated',
  exp: 4102444800,
})}.fake-signature`;

const SPOTIFY_URL = 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ?si=abc';
const SPOTIFY_EMBED = 'https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0';

type Row = Record<string, unknown>;
type UnfurlMode = 'ok' | 'film' | 'book' | 'unauthorized' | 'hang' | 'invalid' | 'error';
type InsertMode = 'ok' | 'jwt-expired' | 'rls' | 'fail';

interface Mock {
  rows: Row[];
  requests: Request[];
  inserts: Row[];
  unfurlMode: UnfurlMode;
  insertMode: InsertMode;
  insertDelayMs: number;
  /** Targeted PATCH/DELETE match no row, as when RLS filters them: 200 []. */
  denyTargeted: boolean;
}

function seedRows(): Row[] {
  return [
    {
      id: 'p1',
      slug: 'la-haine-ab12',
      category: 'film',
      title: 'La Haine',
      subtitle: 'Mathieu Kassovitz',
      extra: '',
      note: '',
      url: null,
      spotify_embed_url: null,
      youtube_id: null,
      domain: null,
      image_url: null,
      pinned: false,
      created_at: '2026-11-28T10:00:00Z',
    },
  ];
}

const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers: { ...cors(route.request()), ...headers },
    body: JSON.stringify(body),
  });

function cors(request: Request): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
    'access-control-expose-headers': 'content-range',
  };
}

async function mockBackend(page: Page): Promise<Mock> {
  const mock: Mock = { rows: seedRows(), requests: [], inserts: [], unfurlMode: 'ok', insertMode: 'ok', insertDelayMs: 0, denyTargeted: false };

  // Anything not explicitly mocked below (fonts, thumbnails, ...) never leaves the machine.
  await page.route(/^https?:\/\/(?!localhost[:/])/, (route) => route.abort());

  const supabase = 'https://example-project.supabase.co';

  await page.route(`${supabase}/auth/v1/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(req) });
    mock.requests.push(req);
    const url = new URL(req.url());
    if (url.pathname.endsWith('/token')) {
      const body = req.postDataJSON() as { email?: string; password?: string };
      if (body.email !== EMAIL || body.password !== PASSWORD) {
        return json(route, 400, { code: 'invalid_credentials', error: 'invalid_grant', error_description: 'Invalid login credentials' });
      }
      return json(route, 200, {
        access_token: ACCESS_TOKEN,
        refresh_token: 'fake-refresh-token',
        expires_in: 3600,
        token_type: 'bearer',
        user: USER,
      });
    }
    if (url.pathname.endsWith('/user')) return json(route, 200, USER);
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, headers: cors(req) });
    return json(route, 404, {});
  });

  await page.route(`${supabase}/rest/v1/posts**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(req) });
    mock.requests.push(req);
    const method = req.method();
    if (method === 'GET') {
      const limit = Number(new URL(req.url()).searchParams.get('limit') ?? mock.rows.length);
      return json(route, 200, mock.rows.slice(0, limit));
    }
    if (method === 'POST') {
      const body = req.postDataJSON() as Row;
      mock.inserts.push(body);
      if (mock.insertDelayMs) await new Promise((r) => setTimeout(r, mock.insertDelayMs));
      if (mock.insertMode === 'jwt-expired') return json(route, 401, { code: 'PGRST301', message: 'JWT expired' });
      if (mock.insertMode === 'fail') return json(route, 500, { code: 'XX000', message: 'internal detail' });
      if (mock.insertMode === 'rls') {
        return json(route, 403, { code: '42501', message: 'new row violates row-level security policy for table "posts"' });
      }
      const row = { ...body, id: `new-${mock.inserts.length}`, created_at: '2026-11-29T10:00:00Z' };
      mock.rows.unshift(row);
      return json(route, 201, row);
    }
    if (method === 'DELETE' || method === 'PATCH') {
      const params = new URL(req.url()).searchParams;
      const wantsRows = (req.headers()['prefer'] ?? '').includes('return=representation');
      const reply = (affected: Row[]) =>
        wantsRows ? json(route, 200, affected.map((r) => ({ id: r.id }))) : route.fulfill({ status: 204, headers: cors(req) });
      if (mock.denyTargeted && params.has('id') && params.get('id')!.startsWith('eq.')) return reply([]);
      const eqId = params.get('id')?.startsWith('eq.') ? params.get('id')!.slice(3) : null;
      const neqId = params.get('id')?.startsWith('neq.') ? params.get('id')!.slice(4) : null;
      const matches = (r: Row) =>
        (eqId === null || r.id === eqId) && (neqId === null || r.id !== neqId) && (!params.has('pinned') || r.pinned === true);
      const affected = mock.rows.filter(matches);
      if (method === 'DELETE') mock.rows = mock.rows.filter((r) => !matches(r));
      else for (const r of affected) Object.assign(r, req.postDataJSON());
      return reply(affected);
    }
    return json(route, 405, {});
  });

  await page.route(`${supabase}/storage/v1/object/**`, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(req) });
    mock.requests.push(req);
    return json(route, 200, { Key: 'post-images/x' });
  });

  await page.route('**/api/unfurl*', async (route) => {
    const req = route.request();
    mock.requests.push(req);
    switch (mock.unfurlMode) {
      case 'unauthorized':
        return json(route, 401, { error: 'unauthorized' });
      case 'invalid':
        return json(route, 400, { error: 'private-host' });
      case 'film':
        return json(route, 200, {
          kind: 'article',
          suggestedCategory: 'film',
          title: 'Superbad',
          subtitle: 'Greg Mottola · 2007',
          extra: '',
          imageUrl: 'https://a.ltrbxd.com/resized/film-poster/4/7/7/7/6/47776-superbad-0-600-0-900-crop.jpg?v=b43686efcb',
          spotifyEmbedUrl: null,
          youtubeId: null,
          domain: 'letterboxd.com',
        });
      case 'book':
        return json(route, 200, {
          kind: 'article',
          suggestedCategory: 'libri',
          title: 'Lezioni di meraviglia',
          subtitle: 'Andrea Colamedici, Maura Gancitano',
          extra: '',
          imageUrl: 'https://m.media-amazon.com/images/S/x/35148869.jpg',
          spotifyEmbedUrl: null,
          youtubeId: null,
          domain: 'goodreads.com',
        });
      case 'error':
        return json(route, 500, { error: 'server-error' });
      case 'hang':
        return; // never answers: the client-side timeout must kick in
      default:
        return json(route, 200, {
          kind: 'spotify',
          suggestedCategory: 'musica',
          title: 'Nights',
          subtitle: 'Frank Ocean',
          extra: 'Brano',
          imageUrl: 'https://i.scdn.co/image/abc',
          spotifyEmbedUrl: SPOTIFY_EMBED,
          youtubeId: null,
          domain: 'open.spotify.com',
        });
    }
  });

  return mock;
}

function byMethod(mock: Mock, method: string, path: string): Request[] {
  return mock.requests.filter((r) => r.method() === method && new URL(r.url()).pathname.endsWith(path));
}

async function login(page: Page): Promise<void> {
  const form = page.locator('[data-view="login"]');
  await form.getByLabel('Email').fill(EMAIL);
  await form.getByLabel('Password').fill(PASSWORD);
  await form.getByRole('button', { name: 'Entra' }).click();
  await expect(page.locator('[data-view="console"]')).toBeVisible();
}

async function openConsole(page: Page, setup?: (mock: Mock) => void): Promise<Mock> {
  const mock = await mockBackend(page);
  setup?.(mock);
  await page.goto('/admin');
  await login(page);
  await expect(page.locator('[data-post-list] li')).toHaveCount(1);
  return mock;
}

const toast = (page: Page) => page.locator('#toast [data-toast-text]');

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test.describe('logged out', () => {
  test('/admin shows only the login form, is noindex and never cached', async ({ page }) => {
    const mock = await mockBackend(page);
    const response = await page.goto('/admin');
    expect(response?.headers()['cache-control']).toBe('no-store');
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('[data-view="login"]')).toBeVisible();
    await expect(page.locator('[data-view="console"]')).toBeHidden();
    // Light DOM only: Playwright locators also pierce the dev toolbar's shadow roots (which have their own h1s).
    expect(await page.evaluate(() => document.querySelectorAll('h1').length)).toBe(1);
    // No post data in the server HTML.
    expect(await response?.text()).not.toContain('La Haine');
    expect(byMethod(mock, 'GET', '/rest/v1/posts')).toHaveLength(0);
  });

  test('the home page does not link to the admin', async ({ page }) => {
    await mockBackend(page);
    await page.goto('/');
    await expect(page.locator('a[href*="admin"]')).toHaveCount(0);
  });

  test('a wrong password shows a neutral error', async ({ page }) => {
    await mockBackend(page);
    await page.goto('/admin');
    const form = page.locator('[data-view="login"]');
    await form.getByLabel('Email').fill(EMAIL);
    await form.getByLabel('Password').fill('wrong-password-not-real');
    await form.getByRole('button', { name: 'Entra' }).click();
    await expect(form.getByRole('alert')).toHaveText('Credenziali non valide');
    await expect(page.locator('[data-view="console"]')).toBeHidden();
  });
});

test.describe('console', () => {
  test('logging in shows the console and the recent posts; Esci returns to login', async ({ page }) => {
    await openConsole(page);
    await expect(page.locator('[data-post-list] li').first()).toContainText('La Haine');
    await expect(page.locator('[data-post-list] li a', { hasText: 'Apri' })).toHaveAttribute('href', '/p/la-haine-ab12');
    await page.getByRole('button', { name: 'Esci' }).click();
    await expect(page.locator('[data-view="login"]')).toBeVisible();
    await expect(page.locator('[data-view="console"]')).toBeHidden();
  });

  test('focus moves to the composer after login and to the email field after logout', async ({ page }) => {
    await openConsole(page);
    await expect(page.locator('#composer-title')).toBeFocused();
    await page.getByRole('button', { name: 'Esci' }).click();
    await expect(page.locator('#login-email')).toBeFocused();
  });

  test('publishing a thought sends a pensieri post and lists it', async ({ page }) => {
    const mock = await openConsole(page);
    await page.getByRole('tab', { name: 'Pensiero' }).click();
    const panel = page.locator('#panel-thought');
    await panel.getByLabel('Pensiero').fill('ciao mondo, una nota');
    await panel.getByRole('button', { name: 'Pubblica' }).click();
    await expect(toast(page)).toHaveText('Pubblicato');

    expect(mock.inserts).toHaveLength(1);
    const body = mock.inserts[0];
    expect(body.category).toBe('pensieri');
    expect(body.title).toBe('');
    expect(body.note).toBe('ciao mondo, una nota');
    expect(body.subtitle).toBe('#pensiero');
    expect(String(body.slug)).toMatch(SLUG_RE);
    expect(String(body.slug)).toMatch(/^ciao-mondo-una-nota-/);

    await expect(page.locator('[data-post-list] li')).toHaveCount(2);
    await expect(page.locator('[data-post-list] li').first()).toContainText('ciao mondo, una nota');
    await expect(panel.getByLabel('Pensiero')).toHaveValue('');
  });

  test('a double click on publish sends exactly one insert', async ({ page }) => {
    const mock = await openConsole(page);
    mock.insertDelayMs = 300;
    await page.getByRole('tab', { name: 'Pensiero' }).click();
    const panel = page.locator('#panel-thought');
    await panel.getByLabel('Pensiero').fill('una volta sola');
    await panel.getByRole('button', { name: 'Pubblica' }).dblclick();
    await expect(toast(page)).toHaveText('Pubblicato');
    expect(byMethod(mock, 'POST', '/rest/v1/posts')).toHaveLength(1);
  });

  for (const mode of ['jwt-expired', 'rls'] as const) {
    test(`an insert rejected as ${mode} keeps the draft and asks to log in again`, async ({ page }) => {
      const mock = await openConsole(page);
      mock.insertMode = mode;
      await page.getByRole('tab', { name: 'Pensiero' }).click();
      const panel = page.locator('#panel-thought');
      await panel.getByLabel('Pensiero').fill('bozza da salvare');
      await panel.getByRole('button', { name: 'Pubblica' }).click();
      await expect(toast(page)).toHaveText('Accesso scaduto, rientra');
      await expect(page.locator('[data-view="login"]')).toBeVisible();
      await expect(page.locator('[data-view="console"]')).toBeHidden();
      await expect(panel.getByLabel('Pensiero')).toHaveValue('bozza da salvare');

      mock.insertMode = 'ok';
      await login(page);
      await expect(panel.getByLabel('Pensiero')).toHaveValue('bozza da salvare');
      await panel.getByRole('button', { name: 'Pubblica' }).click();
      await expect(toast(page)).toHaveText('Pubblicato');
      expect(mock.inserts).toHaveLength(2);
    });
  }
});

test.describe('link composer', () => {
  async function typeLink(page: Page, url: string) {
    await page.locator('#panel-link').getByLabel('Link', { exact: true }).fill(url);
  }

  test('a successful unfurl pre-fills the fields and publish sends the normalised url', async ({ page }) => {
    const mock = await openConsole(page);
    const panel = page.locator('#panel-link');
    await typeLink(page, `  ${SPOTIFY_URL}  `);
    await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue('Nights');
    await expect(panel.getByLabel('Sottotitolo')).toHaveValue('Frank Ocean');
    await expect(panel.getByLabel('Extra')).toHaveValue('Brano');
    await expect(panel.getByLabel('Categoria')).toHaveValue('musica');

    const unfurl = byMethod(mock, 'GET', '/api/unfurl');
    expect(unfurl).toHaveLength(1);
    expect(unfurl[0].headers()['authorization']).toBe(`Bearer ${ACCESS_TOKEN}`);
    expect(new URL(unfurl[0].url()).searchParams.get('url')).toBe(SPOTIFY_URL);

    await panel.getByLabel('Nota').fill('in loop');
    await panel.getByLabel('Fissa in alto').check();
    await panel.getByRole('button', { name: 'Pubblica' }).click();
    await expect(toast(page)).toHaveText('Pubblicato');

    const body = mock.inserts[0];
    expect(body).toMatchObject({
      category: 'musica',
      title: 'Nights',
      subtitle: 'Frank Ocean',
      note: 'in loop',
      url: SPOTIFY_URL,
      spotify_embed_url: SPOTIFY_EMBED,
      domain: 'open.spotify.com',
      image_url: 'https://i.scdn.co/image/abc',
      pinned: true,
    });
    expect(String(body.slug)).toMatch(/^nights-/);
    // Pinning clears the previous pin first.
    expect(byMethod(mock, 'PATCH', '/rest/v1/posts')).toHaveLength(1);
    await expect(panel.getByLabel('Link', { exact: true })).toHaveValue('');
  });

  for (const [mode, link, category, title, subtitle, image, domain] of [
    ['film', 'https://letterboxd.com/film/superbad/', 'film', 'Superbad', 'Greg Mottola · 2007', 'https://a.ltrbxd.com/resized/film-poster/4/7/7/7/6/47776-superbad-0-600-0-900-crop.jpg?v=b43686efcb', 'letterboxd.com'],
    ['book', 'https://www.goodreads.com/book/show/35148869', 'libri', 'Lezioni di meraviglia', 'Andrea Colamedici, Maura Gancitano', 'https://m.media-amazon.com/images/S/x/35148869.jpg', 'goodreads.com'],
  ] as const) {
    test(`pasting a ${mode} link fills category, title, author/director and the cover by itself`, async ({ page }) => {
      const mock = await openConsole(page, (m) => {
        m.unfurlMode = mode;
      });
      const panel = page.locator('#panel-link');
      await typeLink(page, link);
      await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue(title);
      await expect(panel.getByLabel('Sottotitolo')).toHaveValue(subtitle);
      await expect(panel.getByLabel('Categoria')).toHaveValue(category);
      await expect(panel.locator('img').first()).toHaveAttribute('src', image);

      await panel.getByRole('button', { name: 'Pubblica' }).click();
      await expect(toast(page)).toHaveText('Pubblicato');
      expect(mock.inserts[0]).toMatchObject({
        category,
        title,
        subtitle,
        url: link,
        image_url: image,
        domain,
      });
    });
  }

  test('changing to a link whose preview fails clears the auto-filled text of the previous link', async ({ page }) => {
    const mock = await openConsole(page);
    const panel = page.locator('#panel-link');
    await typeLink(page, SPOTIFY_URL);
    await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue('Nights');
    mock.unfurlMode = 'error';
    await typeLink(page, 'https://www.example.com/articolo');
    await expect(page.locator('[data-link-status]')).toHaveText('Anteprima non disponibile: compila a mano');
    await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue('');
    await expect(panel.getByLabel('Sottotitolo')).toHaveValue('');
    await expect(panel.getByLabel('Extra')).toHaveValue('');
  });

  test('text the owner typed survives a link change', async ({ page }) => {
    const mock = await openConsole(page);
    const panel = page.locator('#panel-link');
    await typeLink(page, SPOTIFY_URL);
    await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue('Nights');
    await panel.getByLabel('Sottotitolo').fill('Scritto da me');
    mock.unfurlMode = 'error';
    await typeLink(page, 'https://www.example.com/articolo');
    await expect(page.locator('[data-link-status]')).toHaveText('Anteprima non disponibile: compila a mano');
    await expect(panel.getByLabel('Titolo', { exact: true })).toHaveValue('');
    await expect(panel.getByLabel('Sottotitolo')).toHaveValue('Scritto da me');
  });

  test('an unfurl 401 asks to log in again and keeps the draft', async ({ page }) => {
    const mock = await openConsole(page);
    mock.unfurlMode = 'unauthorized';
    await typeLink(page, SPOTIFY_URL);
    await expect(toast(page)).toHaveText('Accesso scaduto, rientra');
    await expect(page.locator('[data-view="login"]')).toBeVisible();
    await expect(page.locator('#panel-link').getByLabel('Link', { exact: true })).toHaveValue(SPOTIFY_URL);
  });

  test('a private or invalid link is reported as such', async ({ page }) => {
    const mock = await openConsole(page);
    mock.unfurlMode = 'invalid';
    await typeLink(page, 'https://example.com/x');
    await expect(page.locator('[data-link-status]')).toHaveText('Link non valido');
  });

  test('an unfurl timeout lets you fill the fields by hand and still publish', async ({ page }) => {
    const mock = await openConsole(page);
    // Installed after load: only the unfurl timer needs a fake clock.
    await page.clock.install();
    mock.unfurlMode = 'hang';
    const panel = page.locator('#panel-link');
    await typeLink(page, 'https://www.example.com/articolo');
    await expect(page.locator('[data-link-status]')).toHaveText('Leggo il link…');
    await expect.poll(() => byMethod(mock, 'GET', '/api/unfurl').length).toBe(1);
    await page.clock.fastForward(6500);
    await expect(page.locator('[data-link-status]')).toHaveText('Anteprima non disponibile: compila a mano');

    await panel.getByLabel('Titolo', { exact: true }).fill('Un articolo');
    await panel.getByLabel('Categoria').selectOption('articoli');
    await panel.getByRole('button', { name: 'Pubblica' }).click();
    await expect(toast(page)).toHaveText('Pubblicato');
    expect(mock.inserts[0]).toMatchObject({
      category: 'articoli',
      title: 'Un articolo',
      url: 'https://www.example.com/articolo',
      domain: 'example.com',
    });
  });
});

test.describe('file composer', () => {
  // 1x1 PNG: decoded and re-encoded by the real browser canvas.
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  );
  const PUBLIC_PREFIX = 'https://example-project.supabase.co/storage/v1/object/public/post-images/';

  async function pickImage(page: Page) {
    await page.getByRole('tab', { name: 'Carica File' }).click();
    await page.locator('#file-input').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('[data-file-status]')).toHaveText('Immagine pronta');
    await page.locator('#panel-file').getByLabel('Titolo', { exact: true }).fill('Una foto');
  }

  test('uploads the compressed image, then publishes the post with its public URL', async ({ page }) => {
    const mock = await openConsole(page);
    await pickImage(page);
    await page.locator('#panel-file').getByRole('button', { name: 'Carica e pubblica' }).click();
    await expect(toast(page)).toHaveText('Pubblicato');

    const uploads = byMethod(mock, 'POST', '.webp');
    expect(uploads).toHaveLength(1);
    const path = new URL(uploads[0].url()).pathname;
    expect(path).toMatch(/^\/storage\/v1\/object\/post-images\/\d{4}\/[0-9a-f-]{36}\.webp$/);
    expect(mock.inserts[0]).toMatchObject({ category: 'arte', title: 'Una foto' });
    expect(String(mock.inserts[0].image_url)).toBe(`${PUBLIC_PREFIX}${path.split('/post-images/')[1]}`);
  });

  test('removes the uploaded image when the post cannot be saved', async ({ page }) => {
    const mock = await openConsole(page);
    mock.insertMode = 'fail';
    await pickImage(page);
    await page.locator('#panel-file').getByRole('button', { name: 'Carica e pubblica' }).click();
    await expect(toast(page)).toHaveText('Non riesco a pubblicare, riprova');
    await expect.poll(() => byMethod(mock, 'DELETE', '/storage/v1/object/post-images').length).toBe(1);
    // The draft stays for a retry.
    await expect(page.locator('#panel-file').getByLabel('Titolo', { exact: true })).toHaveValue('Una foto');
  });
});

test.describe('post list actions', () => {
  test('delete asks for confirmation, then sends DELETE', async ({ page }) => {
    const mock = await openConsole(page);
    let message = '';
    page.once('dialog', (dialog) => {
      message = dialog.message();
      void dialog.accept();
    });
    await page.locator('[data-post-list] li').first().getByRole('button', { name: 'Elimina' }).click();
    await expect.poll(() => byMethod(mock, 'DELETE', '/rest/v1/posts').length).toBe(1);
    expect(message).toBe('Eliminare "La Haine"? Non si può annullare.');
    expect(new URL(byMethod(mock, 'DELETE', '/rest/v1/posts')[0].url()).searchParams.get('id')).toBe('eq.p1');
    await expect(toast(page)).toHaveText('Eliminato');
  });

  test('dismissing the confirmation sends nothing', async ({ page }) => {
    const mock = await openConsole(page);
    let asked = false;
    page.once('dialog', (dialog) => {
      asked = true;
      void dialog.dismiss();
    });
    await page.locator('[data-post-list] li').first().getByRole('button', { name: 'Elimina' }).click();
    await expect.poll(() => asked).toBe(true);
    expect(byMethod(mock, 'DELETE', '/rest/v1/posts')).toHaveLength(0);
    await expect(page.locator('[data-post-list] li')).toHaveCount(1);
  });

  test('the pin toggle sends PATCH', async ({ page }) => {
    const mock = await openConsole(page);
    await page.locator('[data-post-list] li').first().getByRole('button', { name: 'Fissa' }).click();
    await expect.poll(() => byMethod(mock, 'PATCH', '/rest/v1/posts').length).toBe(2);
    const patches = byMethod(mock, 'PATCH', '/rest/v1/posts');
    // The target is pinned first, then the others are cleared: never zero pinned posts.
    expect(new URL(patches[0].url()).searchParams.get('id')).toBe('eq.p1');
    expect(patches[0].postDataJSON()).toEqual({ pinned: true });
    expect(new URL(patches[1].url()).searchParams.get('pinned')).toBe('eq.true');
    expect(new URL(patches[1].url()).searchParams.get('id')).toBe('neq.p1');
    expect(patches[1].postDataJSON()).toEqual({ pinned: false });
    await expect(toast(page)).toHaveText('Fissato in alto');
  });

  test('a delete that RLS filters (0 rows) is reported, keeps the row and the image', async ({ page }) => {
    const mock = await openConsole(page, (m) => {
      m.rows[0].image_url = 'https://example-project.supabase.co/storage/v1/object/public/post-images/2026/0b6f2f7e-3a1c-4c39-9a57-2f7c9d1e4b10.webp';
    });
    mock.denyTargeted = true;
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('[data-post-list] li').first().getByRole('button', { name: 'Elimina' }).click();
    await expect(toast(page)).toHaveText('Operazione non riuscita: accesso non valido o non permesso');
    expect(byMethod(mock, 'DELETE', '/rest/v1/posts')).toHaveLength(1);
    expect(byMethod(mock, 'DELETE', '/storage/v1/object/post-images')).toHaveLength(0);
    await expect(page.locator('[data-post-list] li')).toHaveCount(1);
    await expect(page.locator('[data-post-list] li').first()).toContainText('La Haine');
    await expect(page.locator('[data-view="console"]')).toBeVisible();
  });

  test('a pin that RLS filters (0 rows) is reported and clears no other pin', async ({ page }) => {
    const mock = await openConsole(page);
    mock.denyTargeted = true;
    await page.locator('[data-post-list] li').first().getByRole('button', { name: 'Fissa' }).click();
    await expect(toast(page)).toHaveText('Operazione non riuscita: accesso non valido o non permesso');
    expect(byMethod(mock, 'PATCH', '/rest/v1/posts')).toHaveLength(1);
    await expect(page.locator('[data-post-list] li').first().getByRole('button', { name: 'Fissa' })).toBeVisible();
  });
});

test.describe('editing posts', () => {
  const firstRow = (page: Page) => page.locator('[data-post-list] li').first();
  const openEditor = async (page: Page) => {
    await firstRow(page).getByRole('button', { name: 'Modifica' }).click();
    return firstRow(page).locator('form');
  };

  test('Modifica opens a form with the current values and Salva sends only the text fields', async ({ page }) => {
    const mock = await openConsole(page);
    const form = await openEditor(page);
    await expect(form.getByLabel('Titolo', { exact: true })).toHaveValue('La Haine');
    await expect(form.getByLabel('Titolo', { exact: true })).toBeFocused();
    await expect(form.getByLabel('Sottotitolo (autore, artista, regista)')).toHaveValue('Mathieu Kassovitz');

    await form.getByLabel('Categoria').selectOption('libri');
    await form.getByLabel('Titolo', { exact: true }).fill("  L'odio  ");
    await form.getByLabel('Dettaglio (voto, anno, tag)').fill('★ 5/5');
    await form.getByLabel('La tua nota').fill('Bianco e nero chirurgico.');
    await form.getByRole('button', { name: 'Salva' }).click();

    await expect(toast(page)).toHaveText('Salvato');
    const patches = byMethod(mock, 'PATCH', '/rest/v1/posts');
    expect(patches).toHaveLength(1);
    expect(new URL(patches[0].url()).searchParams.get('id')).toBe('eq.p1');
    expect(patches[0].postDataJSON()).toEqual({
      category: 'libri',
      title: "L'odio",
      subtitle: 'Mathieu Kassovitz',
      extra: '★ 5/5',
      note: 'Bianco e nero chirurgico.',
    });
    await expect(firstRow(page).locator('p').first()).toHaveText("L'odio");
    await expect(firstRow(page).locator('form')).toHaveCount(0);
  });

  test('Annulla closes the form, sends nothing and returns focus to Modifica', async ({ page }) => {
    const mock = await openConsole(page);
    const form = await openEditor(page);
    await form.getByLabel('Titolo', { exact: true }).fill('Non salvare');
    await form.getByRole('button', { name: 'Annulla' }).click();
    await expect(firstRow(page).locator('form')).toHaveCount(0);
    await expect(firstRow(page).locator('p').first()).toHaveText('La Haine');
    await expect(firstRow(page).getByRole('button', { name: 'Modifica' })).toBeFocused();
    expect(byMethod(mock, 'PATCH', '/rest/v1/posts')).toHaveLength(0);
  });

  test('a post left with no title and no note is not sent and the form stays open', async ({ page }) => {
    const mock = await openConsole(page);
    const form = await openEditor(page);
    await form.getByLabel('Titolo', { exact: true }).fill('');
    await form.getByLabel('La tua nota').fill('');
    await form.getByRole('button', { name: 'Salva' }).click();
    await expect(toast(page)).toHaveText('Titolo o testo richiesto');
    expect(byMethod(mock, 'PATCH', '/rest/v1/posts')).toHaveLength(0);
    await expect(form).toBeVisible();
  });

  test('an edit that RLS filters (0 rows) is reported and the typed text stays in the form', async ({ page }) => {
    const mock = await openConsole(page);
    mock.denyTargeted = true;
    const form = await openEditor(page);
    await form.getByLabel('Titolo', { exact: true }).fill('Nuovo titolo');
    await form.getByRole('button', { name: 'Salva' }).click();
    await expect(toast(page)).toHaveText('Operazione non riuscita: accesso non valido o non permesso');
    await expect(form.getByLabel('Titolo', { exact: true })).toHaveValue('Nuovo titolo');
  });

  test('a double click on Salva sends exactly one PATCH', async ({ page }) => {
    const mock = await openConsole(page);
    const form = await openEditor(page);
    await form.getByLabel('La tua nota').fill('Una nota');
    await form.getByRole('button', { name: 'Salva' }).dblclick();
    await expect(toast(page)).toHaveText('Salvato');
    expect(byMethod(mock, 'PATCH', '/rest/v1/posts')).toHaveLength(1);
  });
});

test.describe('long post lists', () => {
  test('Carica altri post reveals the older posts and then disappears', async ({ page }) => {
    const mock = await mockBackend(page);
    mock.rows = Array.from({ length: 25 }, (_, i) => ({
      ...seedRows()[0],
      id: `p${i}`,
      slug: `post-${i}`,
      title: `Post ${i}`,
      created_at: new Date(Date.UTC(2026, 10, 28, 10, 0) - i * 3_600_000).toISOString(),
    }));
    await page.goto('/admin');
    await login(page);
    await expect(page.locator('[data-post-list] li')).toHaveCount(20);
    const more = page.getByRole('button', { name: 'Carica altri post' });
    await expect(more).toBeVisible();
    await more.click();
    await expect(page.locator('[data-post-list] li')).toHaveCount(25);
    await expect(more).toBeHidden();
  });

  test('with a short list there is no Carica altri button', async ({ page }) => {
    await openConsole(page);
    await expect(page.getByRole('button', { name: 'Carica altri post' })).toBeHidden();
  });
});
