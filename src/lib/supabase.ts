import { createClient } from '@supabase/supabase-js';
import { readEnv } from './env';

// Anon key only: access is enforced by RLS. No service-role key lives in this app.
function credentials(): { url: string; anonKey: string } {
  const url = readEnv('PUBLIC_SUPABASE_URL');
  const anonKey = readEnv('PUBLIC_SUPABASE_ANON_KEY');
  if (!url || !anonKey) {
    throw new Error('Missing PUBLIC_SUPABASE_URL or PUBLIC_SUPABASE_ANON_KEY');
  }
  return { url, anonKey };
}

/** Server-side client: stateless, never persists or refreshes a session. */
export function createServerClient() {
  const { url, anonKey } = credentials();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Browser client: default session persistence (used by the admin login). */
export function createBrowserClient() {
  const { url, anonKey } = credentials();
  return createClient(url, anonKey);
}
