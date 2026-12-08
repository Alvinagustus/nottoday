export function getEnv(key: string): string | undefined {
  const netlifyEnv = (
    globalThis as {
      Netlify?: { env?: { get?: (k: string) => string | undefined } };
    }
  ).Netlify?.env?.get?.(key);

  if (netlifyEnv !== undefined && netlifyEnv !== '') {
    return netlifyEnv;
  }

  return process.env[key];
}
