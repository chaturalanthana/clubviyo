import { ErrorCode } from '@cluberp/shared';
import { AppError, Errors } from './app-error.js';

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
/** Postgres cannot store a NUL character in `text` (22021) or `jsonb` (22P05). */
const UNSUPPORTED_CHARACTER = new Set(['22021', '22P05']);

/** Drizzle and pg can wrap the driver error, so the SQLSTATE may sit on a `cause`. */
function hasSqlState(error: unknown, matches: (code: unknown) => boolean): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    if ('code' in current && matches((current as { code?: unknown }).code)) return true;
    current = 'cause' in current ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}

export function isUniqueViolation(error: unknown): boolean {
  return hasSqlState(error, (code) => code === UNIQUE_VIOLATION);
}

export function isForeignKeyViolation(error: unknown): boolean {
  return hasSqlState(error, (code) => code === FOREIGN_KEY_VIOLATION);
}

/** Returns null when the failure is not the caller's fault and must stay a 500. */
export function toClientError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  if (hasSqlState(error, (code) => typeof code === 'string' && UNSUPPORTED_CHARACTER.has(code))) {
    return Errors.validation('Text contains an unsupported character.');
  }
  // Services check for duplicates first, so this is a second request that saved the same ID, code or version in between.
  if (isUniqueViolation(error)) {
    return Errors.conflict('This record already exists or was changed by someone else. Refresh and try again.');
  }
  if (error instanceof URIError) return Errors.validation('Request path is invalid.');
  if (!(error instanceof Error) || !('type' in error) || !('status' in error)) return null;
  const { type, status } = error as Error & { type: unknown; status: unknown };
  if (typeof type !== 'string' || typeof status !== 'number' || status < 400 || status > 499) return null;
  const message =
    type === 'entity.parse.failed'
      ? 'Request body is not valid JSON.'
      : type === 'entity.too.large'
        ? 'Request body is too large.'
        : 'Request body could not be read.';
  return new AppError({ code: ErrorCode.VALIDATION_FAILED, message, status });
}
