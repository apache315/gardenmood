// Entry point of the owner console (/admin): wires the session, the three
// composers and the post list. Only the anon key is ever in the browser.

import type { AdminClient } from '../lib/admin-api';
import { createBrowserClient } from '../lib/supabase';
import { initFileComposer } from './admin/composer-file';
import { initLinkComposer } from './admin/composer-link';
import { initThoughtComposer } from './admin/composer-thought';
import type { ConsoleContext } from './admin/context';
import { initPostList } from './admin/post-list';
import { initMissingConfig, initSession } from './admin/session';
import { initTabs } from './admin/tabs';

function start(): void {
  let client: ReturnType<typeof createBrowserClient>;
  try {
    client = createBrowserClient();
  } catch {
    initMissingConfig();
    return;
  }

  let refresh: () => Promise<void> = async () => {};
  const session = initSession(client, () => void refresh());
  const ctx: ConsoleContext = {
    // supabase-js's builder types are deeper than the minimal AdminClient shape.
    db: client as unknown as AdminClient,
    getAccessToken: session.getAccessToken,
    expireSession: session.expire,
    refreshList: () => refresh(),
  };
  refresh = initPostList(ctx);

  initTabs();
  initLinkComposer(ctx);
  initFileComposer(ctx);
  initThoughtComposer(ctx);
}

start();
