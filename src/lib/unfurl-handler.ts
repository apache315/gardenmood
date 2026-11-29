import type { UnfurlResult } from './types';
import { UnfurlError } from './unfurl';

export interface UnfurlDeps {
  getUserId(token: string): Promise<string | null>;
  unfurl(url: string): Promise<UnfurlResult>;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function bearerToken(request: Request): string | null {
  const match = /^Bearer[ \t]+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return match ? match[1] : null;
}

/**
 * Framework-free core of GET /api/unfurl.
 * Order matters: authenticate first, only then look at the URL or fetch anything.
 * Any user whose token resolves is accepted: signups are disabled in Supabase so
 * only the owner exists, and the DB RLS policies are the real owner gate.
 * Never log tokens or the requested URL (it may carry credentials).
 */
export async function handleUnfurl(request: Request, deps: UnfurlDeps): Promise<Response> {
  try {
    const token = bearerToken(request);
    if (!token || !(await deps.getUserId(token))) return json(401, { error: 'unauthorized' });

    const url = new URL(request.url).searchParams.get('url');
    if (!url) return json(400, { error: 'invalid-url' });

    try {
      return json(200, await deps.unfurl(url));
    } catch (err) {
      if (err instanceof UnfurlError) return json(400, { error: err.code });
      throw err;
    }
  } catch {
    return json(500, { error: 'server-error' });
  }
}
