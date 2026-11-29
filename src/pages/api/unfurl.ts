import type { APIRoute } from 'astro';
import { createServerClient } from '../../lib/supabase';
import { unfurl } from '../../lib/unfurl';
import { handleUnfurl } from '../../lib/unfurl-handler';

export const prerender = false;

async function getUserId(token: string): Promise<string | null> {
  try {
    const { data, error } = await createServerClient().auth.getUser(token);
    return error ? null : (data.user?.id ?? null);
  } catch {
    return null;
  }
}

// Only GET is exported: Astro answers 405 for every other method.
export const GET: APIRoute = ({ request }) => handleUnfurl(request, { getUserId, unfurl: (url) => unfurl(url) });
