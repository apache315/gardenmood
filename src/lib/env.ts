type EnvSource = Record<string, string | undefined> | undefined;

/**
 * Pure precedence rule behind `readEnv`: `process.env` wins, but an empty
 * string counts as unset and falls back to `import.meta.env`.
 */
export function pickEnv(name: string, procEnv: EnvSource, metaEnv: EnvSource): string | undefined {
  const fromProcess = procEnv?.[name];
  if (fromProcess) return fromProcess;
  return metaEnv?.[name];
}

/**
 * Reads an environment variable in any runtime we run in:
 * Node/vitest and the Vercel runtime expose `process.env`, while
 * `astro dev` and the client bundle expose `import.meta.env`.
 *
 * Note: the real `import.meta.env` branch cannot be exercised under vitest
 * (`vi.stubEnv` writes to both sources); precedence is covered via `pickEnv`.
 */
export function readEnv(name: string): string | undefined {
  const procEnv = typeof process !== 'undefined' ? process.env : undefined;
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  return pickEnv(name, procEnv, metaEnv);
}
