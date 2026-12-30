import { createServer, type Server } from 'node:http';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startEmbeddedPostgres, type EmbeddedHandle } from '@cluberp/database-infra';
import type { PasswordResetEmailInput } from '../services/password-reset-email.js';

const sendPasswordResetEmail = vi.hoisted(() => vi.fn());
vi.mock('../services/password-reset-email.js', () => ({ sendPasswordResetEmail }));

const GENERIC_MESSAGE = 'If an account exists, reset instructions have been sent.';
const PASSWORD = 'ClubERP!club1';
const ACTIVE = 'active-reset@cluberp.local';
const UNVERIFIED = 'unverified-reset@cluberp.local';
const DISABLED = 'disabled-reset@cluberp.local';
const UNKNOWN = 'nobody-reset@cluberp.local';

let embedded: EmbeddedHandle;
let server: Server;
let baseUrl: string;

async function post(pathname: string, body: unknown) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
}

const forgotPassword = (email: string) => post('/v1/auth/forgot-password', { email });

function emailsTo(address: string): PasswordResetEmailInput[] {
  return sendPasswordResetEmail.mock.calls
    .map(([input]) => input as PasswordResetEmailInput)
    .filter((input) => input.to === address);
}

async function tokenRows(email: string) {
  const { getDb } = await import('../db/client.js');
  const { users } = await import('../db/schema/users.js');
  const { passwordResetTokens } = await import('../db/schema/password-reset.js');
  return getDb()
    .select({ usedAt: passwordResetTokens.usedAt })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(eq(users.email, email));
}

describe('forgot password', () => {
  beforeAll(async () => {
    embedded = await startEmbeddedPostgres();
    process.env.DATABASE_URL = embedded.connectionString;
    const { runMigrations } = await import('../db/migrate.js');
    await runMigrations(embedded.connectionString);

    const { getDb } = await import('../db/client.js');
    const { users } = await import('../db/schema/users.js');
    const { newId, normalizeEmail } = await import('../lib/ids.js');
    const passwordHash = await argon2.hash(PASSWORD);
    const account = (email: string) => ({
      id: newId(),
      email,
      emailNormalized: normalizeEmail(email),
      passwordHash,
      displayName: email,
      emailVerifiedAt: new Date(),
    });
    await getDb()
      .insert(users)
      .values([
        account(ACTIVE),
        { ...account(UNVERIFIED), emailVerifiedAt: null },
        { ...account(DISABLED), status: 'disabled' },
      ]);

    const { createApp } = await import('../app.js');
    server = createServer(createApp());
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not bind test server');
    baseUrl = `http://127.0.0.1:${address.port}`;
  }, 60_000);

  beforeEach(() => {
    sendPasswordResetEmail.mockReset();
    sendPasswordResetEmail.mockResolvedValue({ sent: true });
  });

  afterEach(async () => {
    const { passwordResetsSettled } = await import('../services/auth.js');
    await passwordResetsSettled();
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => server?.close((error) => (error ? reject(error) : resolve())));
    const { closeDb } = await import('../db/client.js');
    await closeDb();
    await embedded?.stop();
  });

  it.each([
    ['an active account', ACTIVE],
    ['an account typed in different case', ACTIVE.toUpperCase()],
    ['an unverified account', UNVERIFIED],
    ['a disabled account', DISABLED],
    ['an email with no account', UNKNOWN],
  ])('gives the same response for %s', async (_label, email) => {
    expect(await forgotPassword(email)).toEqual({ status: 200, json: { message: GENERIC_MESSAGE } });
  });

  it('emails only active accounts', async () => {
    await forgotPassword(DISABLED);
    await forgotPassword(UNKNOWN);
    await forgotPassword(ACTIVE);

    await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(1));
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(await tokenRows(DISABLED)).toHaveLength(0);
  });

  it('responds without waiting for the email to be sent', async () => {
    let finishSending = () => {};
    sendPasswordResetEmail.mockReturnValue(
      new Promise((resolve) => {
        finishSending = () => resolve({ sent: true });
      }),
    );
    try {
      expect(await forgotPassword(ACTIVE)).toEqual({ status: 200, json: { message: GENERIC_MESSAGE } });
      await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(1));
    } finally {
      finishSending();
    }
  });

  it('gives the same response when sending fails', async () => {
    sendPasswordResetEmail.mockRejectedValue(new Error('mail provider down'));

    expect(await forgotPassword(ACTIVE)).toEqual({ status: 200, json: { message: GENERIC_MESSAGE } });
    await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(1));
    expect(await forgotPassword(UNKNOWN)).toEqual({ status: 200, json: { message: GENERIC_MESSAGE } });
  });

  it('keeps only one link valid when requests overlap', async () => {
    await Promise.all(Array.from({ length: 5 }, () => forgotPassword(ACTIVE)));
    await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(5));
    expect((await tokenRows(ACTIVE)).filter((row) => !row.usedAt)).toHaveLength(1);
  });

  it('issues a link that resets the password once and replaces earlier links', async () => {
    await forgotPassword(ACTIVE);
    await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(1));
    await forgotPassword(ACTIVE);
    await vi.waitFor(() => expect(emailsTo(ACTIVE)).toHaveLength(2));
    expect((await tokenRows(ACTIVE)).filter((row) => !row.usedAt)).toHaveLength(1);

    const [first, second] = emailsTo(ACTIVE).map((input) => new URL(input.resetUrl).searchParams.get('token'));
    const newPassword = 'ClubERP!club2';
    expect((await post('/v1/auth/reset-password', { token: first, password: newPassword })).status).toBe(400);
    expect((await post('/v1/auth/reset-password', { token: second, password: newPassword })).status).toBe(200);
    expect((await post('/v1/auth/reset-password', { token: second, password: newPassword })).status).toBe(400);

    expect((await post('/v1/auth/login', { email: ACTIVE, password: PASSWORD })).status).toBe(401);
    expect((await post('/v1/auth/login', { email: ACTIVE, password: newPassword })).status).toBe(200);
  });
});
