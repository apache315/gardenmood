/**
 * Reads an environment variable in any runtime we run in:
 * Node/vitest and the Vercel runtime expose `process.env`, while
 * `astro dev` and the client bundle expose `import.meta.env`.
 * `process.env` wins when both are set.
 */
export function readEnv(name: string): string | undefined {
  if (typeof process !== 'undefined' && process.env && process.env[name] !== undefined) {
    return process.env[name];
  }
  const meta = (import.meta as { env?: Record<string, string | undefined> }).env;
  return meta?.[name];
}
