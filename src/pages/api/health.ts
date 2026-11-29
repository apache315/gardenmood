import type { APIRoute } from 'astro';
import { getPostsSource } from '../../lib/posts';

export const prerender = false;

const headers = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

// Hit daily by the Vercel cron (see vercel.json): the read keeps the free
// Supabase project from being paused after 7 days without activity.
export const GET: APIRoute = async () => {
  try {
    const posts = await getPostsSource().listPosts();
    return new Response(JSON.stringify({ ok: true, posts: posts.length }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 503, headers });
  }
};
