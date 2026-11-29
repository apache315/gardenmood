import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/0001_posts.sql'), 'utf8');

// Statements only (strip `--` comment lines) so comments cannot satisfy or break checks.
const code = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

const OWNER_CHECK = "(select auth.uid()) = '<OWNER_UUID>'::uuid";

type Policy = {
  name: string;
  table: string;
  command: string;
  roles: string;
  using: string | null;
  withCheck: string | null;
};

// Parse EVERY `create policy` block, whatever its name, so a policy that is
// renamed away from "owner" cannot escape the checks below.
const policyBlocks = code.match(/create policy[\s\S]*?;/gi) ?? [];
const policies: Policy[] = policyBlocks.map((block) => {
  const text = block.replace(/\s+/g, ' ').trim();
  const head = text.match(
    /^create policy "([^"]+)" on ([\w.]+) for (\w+) to ([\w, ]+?)(?= using | with check |;)/i,
  );
  if (!head) throw new Error(`Unparseable policy: ${text}`);
  const using = text.match(/ using \((.*?)\)(?= with check | ?;)/i);
  const withCheck = text.match(/ with check \((.*)\);$/i);
  return {
    name: head[1],
    table: head[2].toLowerCase(),
    command: head[3].toLowerCase(),
    roles: head[4].trim().toLowerCase(),
    using: using ? using[1] : null,
    withCheck: withCheck ? withCheck[1] : null,
  };
});

const byTable = (table: string) => policies.filter((p) => p.table === table);
const find = (table: string, name: string) => {
  const p = byTable(table).find((x) => x.name === name);
  if (!p) throw new Error(`Missing policy "${name}" on ${table}`);
  return p;
};

describe('migration 0001_posts.sql: placeholder and secrets', () => {
  it('uses the <OWNER_UUID> placeholder at least 5 times', () => {
    expect(sql.split('<OWNER_UUID>').length - 1).toBeGreaterThanOrEqual(5);
  });

  it('never mentions service_role', () => {
    expect(sql.toLowerCase()).not.toContain('service_role');
  });

  it('tells the applier to run a substituted copy and not commit the real UUID', () => {
    expect(sql).toMatch(/COPIA/);
    expect(sql).toMatch(/NON committare/);
  });
});

describe('migration 0001_posts.sql: row level security', () => {
  it('enables row level security on posts', () => {
    expect(code).toMatch(/alter table public\.posts enable row level security/i);
  });

  it('has no "for all" policy', () => {
    expect(code).not.toMatch(/for\s+all/i);
  });

  it('defines exactly the expected policy names per table', () => {
    expect(policies.length).toBe(7);
    expect(byTable('public.posts').map((p) => p.name).sort()).toEqual(
      ['owner delete', 'owner insert', 'owner update', 'public read'].sort(),
    );
    expect(byTable('storage.objects').map((p) => p.name).sort()).toEqual(
      ['owner delete', 'owner select', 'owner upload'].sort(),
    );
  });

  it('public read is select-only for anon and authenticated, using (true)', () => {
    const p = find('public.posts', 'public read');
    expect(p.command).toBe('select');
    expect(p.roles).toBe('anon, authenticated');
    expect(p.using).toBe('true');
    expect(p.withCheck).toBeNull();
  });

  it.each([
    ['public.posts', 'owner insert', 'insert', false, true],
    ['public.posts', 'owner update', 'update', true, true],
    ['public.posts', 'owner delete', 'delete', true, false],
    ['storage.objects', 'owner upload', 'insert', false, true],
    ['storage.objects', 'owner delete', 'delete', true, false],
    ['storage.objects', 'owner select', 'select', true, false],
  ])('%s "%s": for %s, to authenticated, owner-scoped', (table, name, command, hasUsing, hasCheck) => {
    const p = find(table, name);
    expect(p.command).toBe(command);
    expect(p.roles).toBe('authenticated');
    if (hasUsing) {
      expect(p.using).not.toBeNull();
      expect(p.using).toContain(OWNER_CHECK);
    } else {
      expect(p.using).toBeNull();
    }
    if (hasCheck) {
      expect(p.withCheck).not.toBeNull();
      expect(p.withCheck).toContain(OWNER_CHECK);
    } else {
      expect(p.withCheck).toBeNull();
    }
  });

  it('every storage.objects policy is limited to the post-images bucket', () => {
    for (const p of byTable('storage.objects')) {
      expect(`${p.using ?? ''} ${p.withCheck ?? ''}`).toContain("bucket_id = 'post-images'");
    }
  });

  it('every select policy on storage.objects is to authenticated and owner-scoped', () => {
    const selects = byTable('storage.objects').filter((p) => p.command === 'select');
    expect(selects.length).toBeGreaterThan(0);
    for (const p of selects) {
      expect(p.roles).toBe('authenticated');
      expect(p.using).toContain(OWNER_CHECK);
    }
  });
});

describe('migration 0001_posts.sql: bucket and constraints', () => {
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

  describe('spotify_embed_url check', () => {
    const pattern = code.match(/spotify_embed_url ~ '([^']+)'/)?.[1];
    const re = new RegExp(pattern ?? '(?!)');

    it('is anchored at both ends', () => {
      expect(pattern).toBeDefined();
      expect(pattern!.startsWith('^')).toBe(true);
      expect(pattern!.endsWith('$')).toBe(true);
    });

    it('accepts a real embed URL with query string', () => {
      expect(re.test('https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ?utm_source=generator&theme=0')).toBe(true);
      expect(re.test('https://open.spotify.com/embed/album/7eqoqGkKwgOaWNNHx90uEZ')).toBe(true);
    });

    it('rejects trailing quote or space and other hosts', () => {
      expect(re.test('https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ"')).toBe(false);
      expect(re.test('https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ onload=x')).toBe(false);
      expect(re.test('https://open.spotify.com/embed/track/7eqoqGkKwgOaWNNHx90uEZ ')).toBe(false);
      expect(re.test('https://open.spotify.com/embed/track/abc?x="><script>')).toBe(false);
      expect(re.test('https://evil.example/open.spotify.com/embed/track/abc')).toBe(false);
    });
  });
});
