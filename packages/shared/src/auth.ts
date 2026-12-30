import { z } from 'zod';

export const loginRequestSchema = z
  .object({
    email: z.string().email().max(320),
    password: z.string().min(8).max(200),
  })
  .strict();

export const tenantSignupRequestSchema = z
  .object({
    tenantName: z.string().trim().min(2).max(120),
    displayName: z.string().trim().min(1).max(120),
    email: z.string().email().max(320),
    password: z.string().min(10).max(200),
  })
  .strict();

export const verifyEmailRequestSchema = z
  .object({
    token: z.string().min(20).max(200),
  })
  .strict();

export const resendVerificationRequestSchema = z
  .object({
    email: z.string().email().max(320),
    password: z.string().min(8).max(200),
  })
  .strict();

export const forgotPasswordRequestSchema = z
  .object({
    email: z.string().email().max(320),
  })
  .strict();

export const verifyResetRequestSchema = z
  .object({
    token: z.string().min(20).max(200),
  })
  .strict();

export const resetPasswordRequestSchema = z
  .object({
    token: z.string().min(20).max(200),
    password: z.string().min(10).max(200),
  })
  .strict();

export const changePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(8).max(200).optional(),
    newPassword: z.string().min(10).max(200),
  })
  .strict();

export const membershipSchema = z.object({
  tenantId: z.string().uuid(),
  tenantName: z.string(),
  roleId: z.string().uuid(),
  roleKey: z.string(),
  permissions: z.array(z.string()),
});

export const meResponseSchema = z.object({
  user: z.object({
    id: z.string().uuid(),
    email: z.string().email(),
    displayName: z.string(),
    mustChangePassword: z.boolean().optional(),
  }),
  memberships: z.array(membershipSchema),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type TenantSignupRequest = z.infer<typeof tenantSignupRequestSchema>;
export type VerifyEmailRequest = z.infer<typeof verifyEmailRequestSchema>;
export type ResendVerificationRequest = z.infer<typeof resendVerificationRequestSchema>;
export type ForgotPasswordRequest = z.infer<typeof forgotPasswordRequestSchema>;
export type VerifyResetRequest = z.infer<typeof verifyResetRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
export type MembershipDto = z.infer<typeof membershipSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;

export const TENANT_HEADER = 'x-tenant-id';
export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const CORRELATION_HEADER = 'x-correlation-id';
