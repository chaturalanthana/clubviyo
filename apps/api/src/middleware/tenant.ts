import type { NextFunction, Request, Response } from 'express';
import { TENANT_HEADER, catalogPermissionKeys, type PermissionKey } from '@cluberp/shared';
import { eq } from 'drizzle-orm';
import { getRequestContext } from '../context/als.js';
import type { TenantContext } from '../context/tenant.js';
import { getDb } from '../db/client.js';
import { tenants } from '../db/schema/tenants.js';
import { Errors } from '../errors/app-error.js';
import { findMembershipWithPermissions } from '../repositories/rbac.js';
import { withTenantTransaction } from '../db/tenant-tx.js';
import { loadSquadAccess } from '../services/access.js';
import { isUuid } from '../lib/ids.js';

declare global {
  namespace Express {
    interface Request {
      tenant?: TenantContext;
    }
  }
}

export async function resolveTenant(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.auth) {
      next(Errors.unauthenticated());
      return;
    }
    const tenantId = req.header(TENANT_HEADER);
    if (!tenantId) {
      next(Errors.tenantMissing());
      return;
    }
    if (!isUuid(tenantId)) {
      next(Errors.tenantInvalid());
      return;
    }
    if (req.body && typeof req.body === 'object' && 'tenant_id' in req.body) {
      delete (req.body as { tenant_id?: unknown }).tenant_id;
    }
    if (req.body && typeof req.body === 'object' && 'tenantId' in req.body) {
      delete (req.body as { tenantId?: unknown }).tenantId;
    }

    const correlationId = getRequestContext()?.correlationId ?? 'unscoped';
    const requestMeta = getRequestContext();

    if (req.auth.platformAdminId) {
      const db = getDb();
      const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
      if (!tenantRow || tenantRow.status !== 'active') {
        next(Errors.tenantInvalid());
        return;
      }
      const tenant: TenantContext = {
        tenantId,
        userId: req.auth.userId,
        isPlatformAdmin: true,
        sessionId: req.auth.sessionId,
        permissions: new Set(catalogPermissionKeys() as PermissionKey[]),
        squadScope: 'all',
        assignedSquadIds: null,
        correlationId,
        actorIp: requestMeta?.clientIp,
        actorUserAgent: requestMeta?.userAgent,
      };
      req.tenant = tenant;
      const store = getRequestContext();
      if (store) store.tenant = tenant;
      next();
      return;
    }

    const membership = await findMembershipWithPermissions(req.auth.userId, tenantId);
    if (!membership) {
      next(Errors.tenantInvalid());
      return;
    }
    const squadAccess = await withTenantTransaction(tenantId, (tx) => loadSquadAccess(tx, tenantId, req.auth!.userId));
    const tenant: TenantContext = {
      tenantId,
      userId: req.auth.userId,
      sessionId: req.auth.sessionId,
      permissions: new Set(membership.permissions as PermissionKey[]),
      squadScope: squadAccess.scope,
      assignedSquadIds: squadAccess.squadIds,
      correlationId,
      actorIp: requestMeta?.clientIp,
      actorUserAgent: requestMeta?.userAgent,
    };
    req.tenant = tenant;
    const store = getRequestContext();
    if (store) store.tenant = tenant;
    next();
  } catch (error) {
    next(error);
  }
}
