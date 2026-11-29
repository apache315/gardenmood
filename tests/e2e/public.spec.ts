import { test, expect } from '@playwright/test';

// The public pages must be complete from server HTML alone
// (Instagram's in-app browser, JS off).
test.describe('home without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('renders 6 cards, each with exactly one post link', async ({ page }) => {
    await page.goto('/');
    const articles = page.locator('article');
    await expect(articles).toHaveCount(6);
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
    await expect(page.getByRole('link', { name: /^Tutto\b/ })).toHaveText(/Tutto\s*6/);
    await expect(page.getByRole('link', { name: /^Musica\b/ })).toHaveText(/Musica\s*2/);
    await expect(page.getByRole('link', { name: /^Film\b/ })).toHaveText(/Film\s*1/);
  });

  test('the pinned post is featured on tutto only', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-featured] article')).toHaveCount(1);
    await expect(page.locator('[data-featured] a[href="/p/la-haine"]')).toHaveCount(1);

    await page.goto('/?c=musica');
    await expect(page.locator('article')).toHaveCount(2);
    await expect(page.locator('article[data-category="film"]')).toHaveCount(0);
    await expect(page.locator('[data-featured]')).toHaveCount(0);
  });

  test('the search box stays hidden without JavaScript', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-search]')).toBeHidden();
    await expect(page.getByRole('searchbox')).toHaveCount(0);
  });

  test('unknown ?c= falls back to tutto', async ({ page }) => {
    await page.goto('/?c=zzz');
    await expect(page.locator('article')).toHaveCount(6);
    await expect(page.getByRole('link', { name: /^Tutto\b/ })).toHaveAttribute('aria-current', 'true');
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
