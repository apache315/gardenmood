import { test, expect } from '@playwright/test';

// The public pages must be complete from server HTML alone
// (Instagram's in-app browser, JS off).
test.describe('home without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('renders 7 cards, each with exactly one post link', async ({ page }) => {
    await page.goto('/');
    const articles = page.locator('article');
    await expect(articles).toHaveCount(7);
    for (const article of await articles.all()) {
      await expect(article.locator('a[href^="/p/"]')).toHaveCount(1);
    }
  });

  test('head has an absolute og:image and a description', async ({ page }) => {
    await page.goto('/');
    const ogImage = await page.locator('head meta[property="og:image"]').getAttribute('content');
    expect(ogImage).toMatch(/^https?:\/\/[^/]+\/.+/);
    await expect(page.locator('head meta[name="description"]')).toHaveCount(1);
    expect(await page.locator('head meta[name="description"]').getAttribute('content')).toBeTruthy();
  });

  test('?c=film shows only film cards and marks the Film pill as current', async ({ page }) => {
    await page.goto('/?c=film');
    const articles = page.locator('article');
    await expect(articles).toHaveCount(1);
    await expect(articles.first()).toHaveAttribute('data-category', 'film');
    const filmPill = page.getByRole('link', { name: /^Film\b/ });
    await expect(filmPill).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[aria-current="true"]')).toHaveCount(1);
  });

  test('pill counts are computed on the server', async ({ page }) => {
    await page.goto('/?c=film');
    await expect(page.getByRole('link', { name: /^Ultimi\b/ })).toHaveText(/^Ultimi$/);
    await expect(page.getByRole('link', { name: /^Musica\b/ })).toHaveText(/Musica\s*2/);
    await expect(page.getByRole('link', { name: /^Film\b/ })).toHaveText(/Film\s*1/);
  });

  test('the pinned post is featured on ultimi only', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-featured] article')).toHaveCount(1);
    await expect(page.locator('[data-featured] a[href="/p/la-haine"]')).toHaveCount(1);

    await page.goto('/?c=musica');
    await expect(page.locator('article')).toHaveCount(2);
    await expect(page.locator('article[data-category="film"]')).toHaveCount(0);
    await expect(page.locator('[data-featured]')).toHaveCount(0);
  });

  test('ultimi shows the first posts and "Mostra altri" reveals the rest without JavaScript', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('article:visible')).toHaveCount(6);
    await page.getByRole('link', { name: /Mostra altri 1/ }).click();
    await expect(page).toHaveURL(/\?tutti/);
    await expect(page.locator('article:visible')).toHaveCount(7);
    await expect(page.getByRole('link', { name: /Mostra altri/ })).toHaveCount(0);
  });

  test('a category lists everything it has, with no "Mostra altri"', async ({ page }) => {
    await page.goto('/?c=musica');
    await expect(page.locator('article:visible')).toHaveCount(2);
    await expect(page.getByRole('link', { name: /Mostra altri/ })).toHaveCount(0);
  });

  test('the search box stays hidden without JavaScript', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-search]')).toBeHidden();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
  });

  test('unknown ?c= falls back to ultimi', async ({ page }) => {
    await page.goto('/?c=zzz');
    await expect(page.locator('article')).toHaveCount(7);
    await expect(page.getByRole('link', { name: /^Ultimi\b/ })).toHaveAttribute('aria-current', 'true');
  });

  test('no horizontal scroll at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBe(375);
  });

  test('HTML leaks no secret and no admin entry point', async ({ request }) => {
    const html = await (await request.get('/')).text();
    expect(html).not.toContain('drop2026');
    expect(html).not.toContain('ADMIN');
  });

  test('no link points to admin', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('a[href*="admin" i]')).toHaveCount(0);
  });
});

test.describe('home with JavaScript', () => {
  test('search box appears and filters cards client-side', async ({ page }) => {
    await page.goto('/');
    const search = page.getByRole('searchbox', { name: 'Cerca nel feed' });
    await expect(search).toBeVisible();
    await search.fill('haine');
    await expect(page.locator('article:visible')).toHaveCount(1);
    await expect(page.locator('article:visible a[href="/p/la-haine"]')).toHaveCount(1);
  });

  test('"Mostra altri" reveals the rest in place and search reaches hidden posts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('article:visible')).toHaveCount(6);
    await page.getByRole('searchbox', { name: 'Cerca nel feed' }).fill('zeno');
    await expect(page.locator('article:visible')).toHaveCount(1);
    await expect(page.getByRole('link', { name: /Mostra altri/ })).toBeHidden();
    await page.getByRole('searchbox', { name: 'Cerca nel feed' }).fill('');
    await expect(page.locator('article:visible')).toHaveCount(6);
    await page.getByRole('link', { name: /Mostra altri 1/ }).click();
    await expect(page).toHaveURL('/');
    await expect(page.locator('article:visible')).toHaveCount(7);
    await expect(page.getByRole('link', { name: /Mostra altri/ })).toBeHidden();
  });

  test('a search with no match shows the empty state', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('searchbox', { name: 'Cerca nel feed' }).fill('zzqqxx');
    await expect(page.locator('article:visible')).toHaveCount(0);
    await expect(page.getByText('Niente qui, per ora.')).toBeVisible();
  });

  // The focus ring lives on the stretched link's ::after (it covers the card).
  // It must be drawn, and no overflow-clipping ancestor may cut it off.
  for (const category of ['musica', 'film', 'arte', 'articoli', 'pensieri']) {
    test(`keyboard focus on a ${category} card is visible and not clipped`, async ({ page }) => {
      await page.goto(`/?c=${category}`);
      const link = page.locator(`article[data-category="${category}"] a[href^="/p/"]`).first();
      await link.focus();
      const ring = await link.evaluate((a) => {
        const after = getComputedStyle(a, '::after');
        const width = parseFloat(after.outlineWidth);
        const offset = parseFloat(after.outlineOffset);
        const article = a.closest('article')!;
        const box = article.getBoundingClientRect();
        // ::after is inset-0 inside the article's padding box; the ring extends by offset + width.
        const grow = offset + width;
        const outer = {
          left: box.left + article.clientLeft - grow,
          top: box.top + article.clientTop - grow,
          right: box.left + article.clientLeft + article.clientWidth + grow,
          bottom: box.top + article.clientTop + article.clientHeight + grow,
        };
        const clippedBy: string[] = [];
        for (let el: Element | null = article; el && el !== document.documentElement; el = el.parentElement) {
          const s = getComputedStyle(el);
          if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
          const r = el.getBoundingClientRect();
          const pad = {
            left: r.left + el.clientLeft,
            top: r.top + el.clientTop,
            right: r.left + el.clientLeft + el.clientWidth,
            bottom: r.top + el.clientTop + el.clientHeight,
          };
          if (outer.left < pad.left || outer.top < pad.top || outer.right > pad.right || outer.bottom > pad.bottom) {
            clippedBy.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 60));
          }
        }
        return { style: after.outlineStyle, width, color: after.outlineColor, clippedBy };
      });
      expect(ring.style).not.toBe('none');
      expect(ring.width).toBeGreaterThanOrEqual(2);
      expect(ring.color).not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
      expect(ring.clippedBy).toEqual([]);
    });
  }
});

test.describe('HTTP behaviour', () => {
  test('home is cacheable at the edge', async ({ request }) => {
    const response = await request.get('/');
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('s-maxage=60');
  });

  test('robots.txt keeps crawlers out of /admin', async ({ request }) => {
    const response = await request.get('/robots.txt');
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('Disallow: /admin');
  });

  test('unknown paths return 404', async ({ request }) => {
    const response = await request.get('/nonexistent');
    expect(response.status()).toBe(404);
  });
});

// --- Single post page and click-to-load player (Task 5) ---------------------

const NIGHTS = '/p/nights-frank-ocean';
const THOUGHT_NOTE =
  'Il gusto personale non è accumulare roba a caso: è saper tagliare il 95% del rumore di fondo e tenere solo ciò che ti fa venire voglia di creare qualcosa di tuo.';
const SPOTIFY_IFRAME = 'iframe[src*="open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ"]';

test.describe('post page without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('is complete from server HTML: one h1, article OG tags, no iframe', async ({ page, request }) => {
    await page.goto(NIGHTS);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Nights');
    await expect(page.locator('head meta[property="og:title"]')).toHaveAttribute('content', 'Nights');
    const ogUrl = await page.locator('head meta[property="og:url"]').getAttribute('content');
    expect(ogUrl).toMatch(/^https?:\/\/.+\/p\/nights-frank-ocean$/);
    await expect(page.locator('head meta[property="og:type"]')).toHaveAttribute('content', 'article');
    expect(await page.locator('head meta[property="og:image"]').getAttribute('content')).toMatch(/^https?:\/\/[^/]+\/.+/);

    const html = await (await request.get(NIGHTS)).text();
    expect(html).not.toContain('<iframe');
    await expect(page.locator('iframe')).toHaveCount(0);
  });

  test('shows the metadata of the post and a safe link to the source', async ({ page }) => {
    await page.goto(NIGHTS);
    await expect(page.getByText('Frank Ocean · Blonde')).toBeVisible();
    await expect(page.getByText('R&B / ALTERNATIVE')).toBeVisible();
    await expect(page.getByText(/Quel beat switch/)).toBeVisible();
    await expect(page.locator('main time')).toHaveAttribute('datetime', '2026-11-24T20:30:00.000Z');
    const source = page.getByRole('link', { name: /Apri fonte originale/ });
    await expect(source).toHaveAttribute('href', 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ');
    await expect(source).toHaveAttribute('target', '_blank');
    expect(await source.getAttribute('rel')).toContain('noopener');
    await expect(page.getByRole('link', { name: /Tutto l'archivio/ })).toHaveAttribute('href', '/');
  });

  test('offers an external "Apri su Spotify" link instead of a dead player button', async ({ page }) => {
    await page.goto(NIGHTS);
    const fallback = page.getByRole('link', { name: /Apri su Spotify/ });
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveAttribute('href', 'https://open.spotify.com/track/7eqoqGkKwgOaWNNHx90uEZ');
    await expect(fallback).toHaveAttribute('target', '_blank');
    expect(await fallback.getAttribute('rel')).toContain('noopener');
    await expect(page.getByRole('button', { name: 'Carica il player' })).toBeHidden();
    // The "press to load" hint describes a button that is not there without JS.
    await expect(page.getByText(/si carica solo se lo premi/)).toBeHidden();
  });

  test('the share button stays hidden', async ({ page }) => {
    await page.goto(NIGHTS);
    await expect(page.getByRole('button', { name: 'Condividi' })).toBeHidden();
    await expect(page.locator('[data-share]')).toBeHidden();
  });

  test('a short thought without title: the full note is the h1, shown once; og:title is the excerpt', async ({ page }) => {
    await page.goto('/p/il-gusto-personale');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(THOUGHT_NOTE);
    await expect(page.locator('body').getByText(THOUGHT_NOTE, { exact: true })).toHaveCount(1);
    await expect(page.locator('head meta[property="og:title"]')).toHaveAttribute(
      'content',
      'Il gusto personale non è accumulare roba a caso: è saper ta…',
    );
  });

  test('a post without embed or url shows no player UI and no source link', async ({ page }) => {
    await page.goto('/p/il-gusto-personale');
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Apri fonte originale/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Apri su / })).toHaveCount(0);
  });

  test('home play buttons stay hidden', async ({ page }) => {
    await page.goto('/');
    expect(await page.locator('[data-play]').count()).toBeGreaterThan(0);
    for (const button of await page.locator('[data-play]').all()) await expect(button).toBeHidden();
  });

  test('the mini-player is closed and inert in the HTML', async ({ page }) => {
    await page.goto('/');
    const player = page.locator('[data-mini-player]');
    await expect(player).toHaveAttribute('aria-hidden', 'true');
    await expect(player).toHaveAttribute('inert', '');
    await expect(player.locator('iframe')).toHaveCount(0);
  });
});

test.describe('post page with JavaScript', () => {
  test('click-to-load injects the Spotify iframe only on demand', async ({ page }) => {
    await page.goto(NIGHTS);
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Apri su Spotify/ })).toBeHidden();
    await expect(page.getByText(/si carica solo se lo premi/)).toBeVisible();

    const load = page.getByRole('button', { name: 'Carica il player' });
    const box = await load.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await load.click();

    const iframe = page.locator(SPOTIFY_IFRAME);
    await expect(iframe).toBeVisible();
    // Spotify drops to a cramped layout when the iframe is shorter than 152px.
    expect((await iframe.boundingBox())!.height).toBeGreaterThanOrEqual(152);
    await expect(iframe).toHaveAttribute('loading', 'lazy');
    await expect(iframe).toHaveAttribute('title', /Nights/);
    await expect(iframe).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    expect(await iframe.getAttribute('allow')).toContain('encrypted-media');
    await expect(load).toHaveCount(0);
  });

  test('has exactly one h1, a back link and cache headers', async ({ page, request }) => {
    await page.goto(NIGHTS);
    // `main h1`: the Astro dev toolbar (JS on) carries its own headings in shadow DOM.
    await expect(page.locator('main h1')).toHaveCount(1);
    await page.getByRole('link', { name: /Tutto l'archivio/ }).click();
    await expect(page).toHaveURL(/\/$/);

    const response = await request.get(NIGHTS);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('s-maxage=60');
  });

  test('the share button is visible', async ({ page }) => {
    await page.goto(NIGHTS);
    await expect(page.getByRole('button', { name: 'Condividi' })).toBeVisible();
  });

  test('share uses the native sheet when available and stays silent on cancel', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __shared: unknown[]; __mode: string };
      w.__shared = [];
      w.__mode = 'ok';
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data: unknown) => {
          w.__shared.push(data);
          return w.__mode === 'cancel'
            ? Promise.reject(new DOMException('cancelled', 'AbortError'))
            : Promise.resolve();
        },
      });
    });
    await page.goto(NIGHTS);
    const button = page.getByRole('button', { name: 'Condividi' });
    await button.click();
    const shared = (await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared)) as {
      title: string;
      url: string;
    }[];
    expect(shared).toHaveLength(1);
    expect(shared[0].title).toBe('Nights');
    expect(shared[0].url).toMatch(/\/p\/nights-frank-ocean$/);
    await expect(page.locator('#toast')).not.toHaveAttribute('data-open', /.*/);

    await page.evaluate(() => ((window as unknown as { __mode: string }).__mode = 'cancel'));
    await button.click();
    await expect(page.locator('#toast')).not.toHaveAttribute('data-open', /.*/);
    await expect(page.locator('[data-toast-text]')).toHaveText('');
  });

  test('a second tap while the share sheet is open does nothing', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __calls: number };
      w.__calls = 0;
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        // Like a real sheet: a second call while one is open rejects with InvalidStateError.
        value: () => {
          w.__calls++;
          return w.__calls > 1
            ? Promise.reject(new DOMException('already open', 'InvalidStateError'))
            : new Promise(() => {});
        },
      });
    });
    await page.goto(NIGHTS);
    const button = page.getByRole('button', { name: 'Condividi' });
    await button.click();
    await button.click();
    expect(await page.evaluate(() => (window as unknown as { __calls: number }).__calls)).toBe(1);
    await expect(page.locator('#toast')).not.toHaveAttribute('data-open', /.*/);
    await expect(page.locator('[data-toast-text]')).toHaveText('');
  });

  test('without native share it copies the link and announces it, then fades out', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'clipboard permissions are chromium-only');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
    await page.goto(NIGHTS);
    await page.getByRole('button', { name: 'Condividi' }).click();
    await expect(page.locator('#toast')).toHaveAttribute('data-open', '');
    await expect(page.locator('#toast')).toHaveText('Link copiato');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/p\/nights-frank-ocean$/);
    await expect(page.locator('#toast')).not.toHaveAttribute('data-open', /.*/, { timeout: 6000 });
  });

  test('when copying fails it tells the person to copy from the address bar', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
    });
    await page.goto(NIGHTS);
    await page.getByRole('button', { name: 'Condividi' }).click();
    await expect(page.locator('#toast')).toHaveAttribute('data-open', '');
    await expect(page.locator('#toast')).toContainText('Copia il link dalla barra');
  });

  test('no interactive element is nested in a link', async ({ page }) => {
    await page.goto(NIGHTS);
    await expect(page.locator('a a, a button')).toHaveCount(0);
  });
});

test.describe('unknown posts', () => {
  for (const path of ['/p/non-esiste', '/p/Not%20A%20Slug', '/p/-bad-', '/p/UPPER']) {
    test(`${path} is a styled 404 with a link home`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response!.status()).toBe(404);
      await expect(page.locator('main h1')).toHaveCount(1);
      await expect(page.getByRole('link', { name: /Torna all'archivio/ })).toHaveAttribute('href', '/');
      await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expect(page.locator('iframe')).toHaveCount(0);
    });
  }
});

test.describe('mini-player on the home', () => {
  const nightsCard = (page: import('@playwright/test').Page) =>
    page.locator('article', { has: page.locator('a[href="/p/nights-frank-ocean"]') });

  test('only music cards with a valid embed get a play button', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-play]')).toHaveCount(1);
    await expect(nightsCard(page).locator('[data-play]')).toHaveCount(1);
  });

  test('is closed at load: off-screen state is hidden from assistive tech', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Player' })).toHaveCount(0);
    await expect(page.locator('[data-mini-player]')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('[data-mini-player]')).toHaveAttribute('inert', '');
  });

  test('play opens the bar with the iframe, keeps the URL, pads the body; Esc closes it', async ({ page }) => {
    await page.goto('/');
    const card = nightsCard(page);
    const play = card.getByRole('button', { name: 'Riproduci Nights' });
    await play.scrollIntoViewIfNeeded();
    await expect(play).toBeVisible();
    expect((await play.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await expect(play).toHaveAttribute('aria-pressed', 'false');

    // The button must be on top of the card's stretched link, not under it.
    const topmost = await play.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === el || el.contains(hit);
    });
    expect(topmost).toBe(true);

    await play.click();
    await expect(page).toHaveURL(/\/$/);

    const player = page.getByRole('region', { name: 'Player' });
    await expect(player).toBeVisible();
    await expect(player.locator(SPOTIFY_IFRAME)).toBeVisible();
    await expect(player.locator('iframe')).toHaveAttribute('height', '152');
    await expect(play).toHaveAttribute('aria-pressed', 'true');

    // Bar sits inside the viewport at the bottom, and the page gets room for it.
    await expect.poll(async () => {
      const box = await player.boundingBox();
      const viewport = page.viewportSize()!;
      return Math.abs(box!.y + box!.height - viewport.height) < 1;
    }).toBe(true);
    const barHeight = (await player.boundingBox())!.height;
    const padding = await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom));
    expect(padding).toBeGreaterThanOrEqual(barHeight - 1);

    await page.keyboard.press('Escape');
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.locator('[data-mini-player]')).toHaveAttribute('aria-hidden', 'true');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom))).toBe(0);
  });

  test('the close button empties the player and has a 44px target', async ({ page }) => {
    await page.goto('/');
    await nightsCard(page).getByRole('button', { name: 'Riproduci Nights' }).click();
    const player = page.getByRole('region', { name: 'Player' });
    await expect(player.locator('iframe')).toHaveCount(1);
    const close = player.getByRole('button', { name: 'Chiudi player' });
    const box = (await close.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Player' })).toHaveCount(0);
  });

  test('opening moves focus to the close button; Tab reaches the player; Esc returns focus to the card', async ({ page }) => {
    await page.goto('/');
    const play = nightsCard(page).getByRole('button', { name: 'Riproduci Nights' });
    await play.click();
    const player = page.getByRole('region', { name: 'Player' });
    await expect(player.locator('iframe')).toHaveCount(1);
    await expect(player.getByRole('button', { name: 'Chiudi player' })).toBeFocused();

    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');

    // Esc must still work: focus is not parked inside the cross-origin iframe on open.
    await player.getByRole('button', { name: 'Chiudi player' }).focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(play).toBeFocused();
  });

  test('closing while the playing card is hidden by the search moves focus to the search box', async ({ page }) => {
    await page.goto('/');
    await nightsCard(page).getByRole('button', { name: 'Riproduci Nights' }).click();
    await page.getByRole('searchbox', { name: 'Cerca nel feed' }).fill('haine');
    await expect(nightsCard(page)).toBeHidden();
    await page.getByRole('button', { name: 'Chiudi player' }).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('searchbox', { name: 'Cerca nel feed' })).toBeFocused();
  });

  test('pressing play on the playing card again closes the player', async ({ page }) => {
    await page.goto('/');
    const play = nightsCard(page).getByRole('button', { name: 'Riproduci Nights' });
    await play.click();
    await expect(page.locator('iframe')).toHaveCount(1);
    await play.click();
    await expect(page.locator('iframe')).toHaveCount(0);
  });
});

test.describe('interactive elements are never nested in links', () => {
  test('home', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-play]:visible')).toHaveCount(1);
    await expect(page.locator('a a, a button')).toHaveCount(0);
  });

  test('every home article keeps exactly one post link', async ({ page }) => {
    await page.goto('/');
    for (const article of await page.locator('article').all()) {
      await expect(article.locator('a[href^="/p/"]')).toHaveCount(1);
    }
  });
});

test.describe('privacy line', () => {
  test('the footer states when embeds load', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Nessun cookie di tracciamento. Gli embed Spotify e YouTube si caricano solo se premi play.')).toBeVisible();
  });
});

test.describe('launch polish', () => {
  test('a short thought page has no decorative artwork, a music page keeps its cover', async ({ page }) => {
    await page.goto('/p/il-gusto-personale');
    await expect(page.locator('main article img')).toHaveCount(0);
    await page.goto('/p/nights-frank-ocean');
    await expect(page.locator('main article img').first()).toBeVisible();
  });

  test('filtered home views point their canonical to the home', async ({ page }) => {
    await page.goto('/?c=film');
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    expect(new URL(canonical!).pathname).toBe('/');
    expect(new URL(canonical!).search).toBe('');
  });

  test('a post page ends with a link back to the whole archive; a missing post is briefly cacheable', async ({ page, request }) => {
    await page.goto('/p/la-haine');
    await expect(page.locator('a[data-more]')).toHaveAttribute('href', '/');
    const res = await request.get('/p/non-esiste');
    expect(res.status()).toBe(404);
    expect(res.headers()['cache-control']).toContain('s-maxage=60');
  });
});

test.describe('books category', () => {
  test('the Libri pill filters to the book card, labelled as a book', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: /^Libri\b/ }).click();
    await expect(page).toHaveURL(/c=libri/);
    const cards = page.locator('article');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('La coscienza di Zeno');
    await expect(cards.first()).toContainText('Libro');
  });

  test('a book page shows a generated cover, the author and the Libro badge', async ({ page }) => {
    await page.goto('/p/la-coscienza-di-zeno');
    await expect(page.locator('main article h1')).toHaveText('La coscienza di Zeno');
    await expect(page.locator('main article')).toContainText('Italo Svevo');
    await expect(page.locator('main article')).toContainText('Libro');
    await expect(page.locator('main article img').first()).toBeVisible();
  });
});

test.describe('covers that stop loading', () => {
  test.beforeEach(async ({ page }) => {
    // The fixture film has an external poster URL: make it fail like a dead link.
    await page.route('https://letterboxd.test/**', (route) => route.abort());
  });

  test('a card falls back to the generated cover', async ({ page }) => {
    await page.goto('/');
    const img = page.locator('article:has(a[href="/p/la-haine"]) img').first();
    await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
    await expect(img).not.toHaveAttribute('data-fallback', /.+/);
  });

  test('the post page falls back too', async ({ page }) => {
    await page.goto('/p/la-haine');
    const img = page.locator('main article img').first();
    await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml/);
  });
});

