import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/0001_posts.sql'), 'utf8');

// Statements only (strip `--` comment lines) so comments cannot satisfy or break checks.
const code = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

const policies = code.match(/create policy[\s\S]*?;/gi) ?? [];
const ownerPolicies = policies.filter((p) => /owner/i.test(p));

describe('migration 0001_posts.sql', () => {
  it('uses the <OWNER_UUID> placeholder at least 5 times', () => {
    expect(sql.split('<OWNER_UUID>').length - 1).toBeGreaterThanOrEqual(5);
  });

  it('never mentions service_role', () => {
    expect(sql.toLowerCase()).not.toContain('service_role');
  });

  it('enables row level security on posts', () => {
    expect(code).toMatch(/alter table public\.posts enable row level security/i);
  });

  it('has no "for all" policy', () => {
    expect(code).not.toMatch(/for\s+all/i);
  });

  it('has owner policies for posts (insert, update, delete) and storage (insert, delete)', () => {
    expect(ownerPolicies.length).toBe(5);
  });

  it('every owner policy checks (select auth.uid()) against the owner uuid', () => {
    for (const p of ownerPolicies) {
      expect(p).toContain("(select auth.uid()) = '<OWNER_UUID>'::uuid");
    }
  });

  it('keeps public read as select-only for anon and authenticated', () => {
    expect(code).toMatch(/for select to anon, authenticated using \(true\)/i);
  });

  it('does not add a select policy on storage.objects', () => {
    const storageSelect = policies.filter((p) => /storage\.objects/i.test(p) && /for\s+select/i.test(p));
    expect(storageSelect).toEqual([]);
  });

  it('configures the post-images bucket as public, 5MB, image mime types only', () => {
    expect(code).toMatch(/'post-images'/);
    expect(code).toContain('5242880');
    expect(code).toContain("array['image/webp','image/jpeg','image/png']");
    expect(code).toMatch(/on conflict \(id\) do nothing/i);
  });

  it('has defense-in-depth check constraints', () => {
    expect(code).toContain("slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'");
    expect(code).toContain("url ~* '^https?://'");
    expect(code).toContain("image_url ~* '^https://'");
    expect(code).toContain('spotify_embed_url ~');
    expect(code).toContain("youtube_id ~ '^[A-Za-z0-9_-]{11}$'");
    expect(code).toContain('has_content');
  });
});
