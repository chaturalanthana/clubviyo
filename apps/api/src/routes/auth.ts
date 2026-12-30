import { Router } from 'express';
import {
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  tenantSignupRequestSchema,
  verifyEmailRequestSchema,
  verifyResetRequestSchema,
} from '@cluberp/shared';
import { loadConfig } from '../config.js';
import { authenticate } from '../middleware/authenticate.js';
import { validateBody } from '../middleware/validate.js';
import { REFRESH_COOKIE } from '../lib/tokens.js';
import {
  changePassword,
  issueEmailVerification,
  login,
  logout,
  refreshSession,
  requestPasswordReset,
  resendEmailVerification,
  resetPassword,
  verifyEmail,
  verifyPasswordReset,
} from '../services/auth.js';
import { signupTenant } from '../services/platform.js';
import { listMembershipsForUser } from '../repositories/rbac.js';
import { findActiveUser } from '../repositories/sessions.js';
import { Errors } from '../errors/app-error.js';

export const authRouter = Router();

function cookieOptions() {
  const config = loadConfig();
  return {
    httpOnly: true,
    secure: config.COOKIE_SECURE || config.isProd,
    sameSite: config.COOKIE_SAMESITE,
    path: '/v1/auth',
    maxAge: 14 * 24 * 60 * 60 * 1000,
  } as const;
}

authRouter.post('/signup', validateBody(tenantSignupRequestSchema), async (req, res, next) => {
  try {
    const created = await signupTenant(req.body);
    const verification = await issueEmailVerification(created.userId);
    res.status(201).json({
      message: 'Your club is created. Verify your email before signing in.',
      email: created.email,
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/verify-email', validateBody(verifyEmailRequestSchema), async (req, res, next) => {
  try {
    res.json(await verifyEmail(req.body.token));
  } catch (error) {
    next(error);
  }
});

authRouter.post('/resend-verification', validateBody(resendVerificationRequestSchema), async (req, res, next) => {
  try {
    res.json(await resendEmailVerification(req.body.email, req.body.password));
  } catch (error) {
    next(error);
  }
});

authRouter.post('/login', validateBody(loginRequestSchema), async (req, res, next) => {
  try {
    const result = await login({
      email: req.body.email,
      password: req.body.password,
      userAgent: req.header('user-agent'),
      ip: req.ip,
    });
    res.cookie(REFRESH_COOKIE, result.refreshToken, cookieOptions());
    res.json({
      accessToken: result.accessToken,
      user: result.user,
      memberships: result.memberships,
      tenantId: result.tenantId,
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const result = await refreshSession(req.cookies?.[REFRESH_COOKIE]);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    await logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, { path: '/v1/auth' });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    if (!req.auth || req.auth.platformAdminId) throw Errors.unauthenticated();
    const user = await findActiveUser(req.auth.userId);
    if (!user) throw Errors.unauthenticated();
    res.json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        mustChangePassword: Boolean(user.mustChangePassword),
      },
      memberships: await listMembershipsForUser(user.id),
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/change-password', authenticate, validateBody(changePasswordRequestSchema), async (req, res, next) => {
  try {
    if (!req.auth || req.auth.platformAdminId) throw Errors.unauthenticated();
    await changePassword(req.auth.userId, req.body.currentPassword, req.body.newPassword);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/forgot-password', validateBody(forgotPasswordRequestSchema), async (req, res, next) => {
  try {
    res.json(await requestPasswordReset(req.body.email));
  } catch (error) {
    next(error);
  }
});

authRouter.post('/verify-reset', validateBody(verifyResetRequestSchema), async (req, res, next) => {
  try {
    res.json(await verifyPasswordReset(req.body.token));
  } catch (error) {
    next(error);
  }
});

authRouter.post('/reset-password', validateBody(resetPasswordRequestSchema), async (req, res, next) => {
  try {
    res.json(await resetPassword(req.body.token, req.body.password));
  } catch (error) {
    next(error);
  }
});
