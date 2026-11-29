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
