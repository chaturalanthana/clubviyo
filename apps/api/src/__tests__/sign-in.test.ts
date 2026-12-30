import { createServer, type Server } from 'node:http';
import argon2 from 'argon2';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';

const PASSWORD = 'ClubERP!club1';
const WRONG_PASSWORD = 'ClubERP!wrong1';
const ACTIVE = 'active-signin@cluberp.local';
const UNVERIFIED = 'unverified-signin@cluberp.local';
const DISABLED = 'disabled-signin@cluberp.local';
const UNKNOWN = 'nobody-signin@cluberp.local';

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;
let accountHash: string;
let verify: MockInstance<typeof argon2.verify>;

async function post(pathname: string, body: unknown) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

/** The algorithm, version and cost settings, which decide how long a verify takes. */
const costOf = (hash: string) => hash.split('$').slice(1, 4);

describe('sign-in', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);

    const { getDb } = await import('../db/client.js');
    const { users } = await import('../db/schema/users.js');
    const { platformAdmins } = await import('../db/schema/platform.js');
    const { newId, normalizeEmail } = await import('../lib/ids.js');
    accountHash = await argon2.hash(PASSWORD);
    const account = (email: string) => ({
      id: newId(),
      email,
      emailNormalized: normalizeEmail(email),
      passwordHash: accountHash,
      displayName: email,
    });
    await getDb()
      .insert(users)
      .values([
        { ...account(ACTIVE), emailVerifiedAt: new Date() },
        { ...account(UNVERIFIED), emailVerifiedAt: null },
        { ...account(DISABLED), emailVerifiedAt: new Date(), status: 'disabled' },
      ]);
    await getDb()
      .insert(platformAdmins)
      .values([account(ACTIVE), { ...account(DISABLED), status: 'disabled' }]);

    const { createApp } = await import('../app.js');
    server = createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 60_000);

  beforeEach(() => {
    verify = vi.spyOn(argon2, 'verify');
  });

  afterEach(() => {
    verify.mockRestore();
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  describe.each(['/v1/auth/login', '/v1/auth/resend-verification', '/v1/platform/auth/login'])('%s', (pathname) => {
    it.each([
      ['a known email with the wrong password', ACTIVE, WRONG_PASSWORD],
      ['an unknown email', UNKNOWN, PASSWORD],
      ['a disabled account with the right password', DISABLED, PASSWORD],
      ['a disabled account with the wrong password', DISABLED, WRONG_PASSWORD],
    ])('verifies a password and gives the same error for %s', async (_label, email, password) => {
      expect(await post(pathname, { email, password })).toEqual({
        status: 401,
        json: {
          code: 'UNAUTHENTICATED',
          message: 'Email or password is incorrect.',
          correlationId: expect.any(String),
        },
      });

      expect(verify).toHaveBeenCalledTimes(1);
      const [hash, attempted] = verify.mock.calls[0]!;
      expect(costOf(hash)).toEqual(costOf(accountHash));
      expect(attempted).toBe(password);
    });
  });

  it('still signs in with the right password', async () => {
    const tenant = await post('/v1/auth/login', { email: ACTIVE, password: PASSWORD });
    expect(tenant).toMatchObject({ status: 200, json: { user: { email: ACTIVE } } });
    const platform = await post('/v1/platform/auth/login', { email: ACTIVE, password: PASSWORD });
    expect(platform).toMatchObject({ status: 200, json: { admin: { email: ACTIVE } } });
  });

  it('asks for email verification only after the right password', async () => {
    expect((await post('/v1/auth/login', { email: UNVERIFIED, password: WRONG_PASSWORD })).status).toBe(401);
    expect(await post('/v1/auth/login', { email: UNVERIFIED, password: PASSWORD })).toMatchObject({
      status: 403,
      json: { code: 'EMAIL_NOT_VERIFIED' },
    });
  });

  it('still tells people signing up that the email is taken', async () => {
    const signup = { tenantName: 'Second Club', displayName: 'Someone', email: ACTIVE, password: PASSWORD };
    expect(await post('/v1/auth/signup', signup)).toMatchObject({
      status: 409,
      json: { message: 'An account with this email already exists. Sign in instead.' },
    });
  });
});
