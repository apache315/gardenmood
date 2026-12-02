import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://localhost:4321' },
  projects: [
    { name: 'mobile', use: { viewport: { width: 375, height: 812 } } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npx astro dev --port 4321 --ignore-lock',
    url: 'http://localhost:4321',
    reuseExistingServer: !process.env.CI,
    // Fake, non-secret values: every Supabase call in the e2e tests is intercepted.
    env: {
      POSTS_SOURCE: 'fixture',
      PUBLIC_RECENT_POSTS: '5',
      PUBLIC_SUPABASE_URL: 'https://example-project.supabase.co',
      PUBLIC_SUPABASE_ANON_KEY: 'test-anon-key',
      PUBLIC_SITE_URL: 'http://localhost:4321',
    },
  },
});
