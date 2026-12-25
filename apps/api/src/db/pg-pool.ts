import type pg from 'pg';

function isLocalDatabase(connectionString: string): boolean {
  return /(?:@|\/\/)(?:127\.0\.0\.1|localhost)(?::|\/)/.test(connectionString);
}

function sanitizeConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    url.searchParams.delete('sslmode');
    url.searchParams.delete('uselibpqcompat');
    return url.toString();
  } catch {
    return connectionString;
  }
}

export function pgPoolOptions(connectionString: string): pg.PoolConfig {
  const sanitized = sanitizeConnectionString(connectionString);
  if (isLocalDatabase(sanitized)) {
    return { connectionString: sanitized, max: 10, idleTimeoutMillis: 10_000 };
  }
  return {
    connectionString: sanitized,
    max: 4,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 20_000,
    ssl: { rejectUnauthorized: false },
  };
}
