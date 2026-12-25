import { Router } from 'express';
import {
  platformCreateTenantRequestSchema,
  platformLoginRequestSchema,
  platformUpdateTenantStatusSchema,
} from '@cluberp/shared';
import { loadConfig } from '../config.js';
import { authenticatePlatform } from '../middleware/authenticate-platform.js';
import { routeParam, uuidIdParamSchema, validateBody, validateParams } from '../middleware/validate.js';
import { PLATFORM_REFRESH_COOKIE } from '../lib/tokens.js';
import {
  createPlatformTenant,
  listPlatformTenants,
  platformLogin,
  platformLogout,
  platformRefresh,
  updatePlatformTenantStatus,
} from '../services/platform.js';

export const platformRouter = Router();

function cookieOptions() {
  const config = loadConfig();
  return {
    httpOnly: true,
    secure: config.COOKIE_SECURE || config.isProd,
    sameSite: config.COOKIE_SAMESITE,
    path: '/v1/platform/auth',
    maxAge: 14 * 24 * 60 * 60 * 1000,
  } as const;
}

platformRouter.post('/auth/login', validateBody(platformLoginRequestSchema), async (req, res, next) => {
  try {
    const result = await platformLogin({
      email: req.body.email,
      password: req.body.password,
      userAgent: req.header('user-agent'),
      ip: req.ip,
    });
    res.cookie(PLATFORM_REFRESH_COOKIE, result.refreshToken, cookieOptions());
    res.json({ accessToken: result.accessToken, admin: result.admin });
  } catch (error) {
    next(error);
  }
});

platformRouter.post('/auth/refresh', async (req, res, next) => {
  try {
    res.json(await platformRefresh(req.cookies?.[PLATFORM_REFRESH_COOKIE]));
  } catch (error) {
    next(error);
  }
});

platformRouter.post('/auth/logout', async (req, res, next) => {
  try {
    await platformLogout(req.cookies?.[PLATFORM_REFRESH_COOKIE]);
    res.clearCookie(PLATFORM_REFRESH_COOKIE, { path: '/v1/platform/auth' });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

platformRouter.get('/auth/me', authenticatePlatform, async (req, res) => {
  res.json({ admin: req.platformAuth });
});

platformRouter.get('/tenants', authenticatePlatform, async (_req, res, next) => {
  try {
    res.json({ items: await listPlatformTenants() });
  } catch (error) {
    next(error);
  }
});

platformRouter.post('/tenants', authenticatePlatform, validateBody(platformCreateTenantRequestSchema), async (req, res, next) => {
  try {
    res.status(201).json(await createPlatformTenant(req.body));
  } catch (error) {
    next(error);
  }
});

platformRouter.patch(
  '/tenants/:id',
  authenticatePlatform,
  validateParams(uuidIdParamSchema),
  validateBody(platformUpdateTenantStatusSchema),
  async (req, res, next) => {
    try {
      res.json(await updatePlatformTenantStatus(routeParam(req.params.id), req.body.status));
    } catch (error) {
      next(error);
    }
  },
);
