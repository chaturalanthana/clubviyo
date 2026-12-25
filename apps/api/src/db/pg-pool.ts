import type pg from 'pg';

function isLocalDatabase(connectionString: string): boolean {
  return /(?:@|\/\/)(?:127\.0\.0\.1|localhost)(?::|\/)/.test(connectionString);
}

export function pgPoolOptions(connectionString: string): pg.PoolConfig {
  if (isLocalDatabase(connectionString)) {
    return { connectionString, max: 10, idleTimeoutMillis: 10_000 };
  }
  return {
    connectionString,
    max: 4,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 20_000,
    ssl: { rejectUnauthorized: false },
  };
}
