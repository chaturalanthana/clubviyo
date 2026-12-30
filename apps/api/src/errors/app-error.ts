import { ErrorCode, type ApiErrorBody } from '@cluberp/shared';

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly fields?: Record<string, string>;
  readonly serverRecord?: Record<string, unknown>;
  readonly expose: boolean;

  constructor(input: {
    code: string;
    message: string;
    status: number;
    fields?: Record<string, string>;
    serverRecord?: Record<string, unknown>;
    expose?: boolean;
  }) {
    super(input.message);
    this.name = 'AppError';
    this.code = input.code;
    this.status = input.status;
    this.fields = input.fields;
    this.serverRecord = input.serverRecord;
    this.expose = input.expose ?? true;
  }

  toBody(correlationId: string): ApiErrorBody {
    return {
      code: this.code,
      message: this.expose ? this.message : 'An unexpected error occurred.',
      correlationId,
      ...(this.fields ? { fields: this.fields } : {}),
    };
  }
}

export const Errors = {
  unauthenticated: (message = 'Authentication required.') =>
    new AppError({ code: ErrorCode.UNAUTHENTICATED, message, status: 401 }),
  forbidden: (message = 'You are not allowed to perform this action.') =>
    new AppError({ code: ErrorCode.FORBIDDEN, message, status: 403 }),
  tenantMissing: () =>
    new AppError({
      code: ErrorCode.TENANT_CONTEXT_MISSING,
      message: 'X-Tenant-Id header is required.',
      status: 400,
    }),
  tenantInvalid: () =>
    new AppError({
      code: ErrorCode.TENANT_CONTEXT_INVALID,
      message: 'The selected tenant is not valid for this user.',
      status: 403,
    }),
  validation: (message: string, fields?: Record<string, string>) =>
    new AppError({ code: ErrorCode.VALIDATION_FAILED, message, status: 400, fields }),
  notFound: (message = 'Resource not found.') =>
    new AppError({ code: ErrorCode.NOT_FOUND, message, status: 404 }),
  conflict: (message: string, fieldsOrRecord?: Record<string, unknown>) => {
    const serverRecord = fieldsOrRecord && 'updatedAt' in fieldsOrRecord ? fieldsOrRecord : undefined;
    const fields = serverRecord ? undefined : (fieldsOrRecord as Record<string, string> | undefined);
    return new AppError({ code: ErrorCode.CONFLICT, message, status: 409, fields, serverRecord });
  },
  invalidState: (message: string) =>
    new AppError({ code: ErrorCode.INVALID_STATE_TRANSITION, message, status: 409 }),
  emailNotVerified: (message = 'Verify your email before signing in.') =>
    new AppError({ code: ErrorCode.EMAIL_NOT_VERIFIED, message, status: 403 }),
  internal: (message = 'An unexpected error occurred.') =>
    new AppError({ code: ErrorCode.INTERNAL, message, status: 500, expose: false }),
};
