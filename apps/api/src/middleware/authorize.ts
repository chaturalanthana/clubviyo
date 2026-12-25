import type { NextFunction, Request, Response } from 'express';
import { hasPermission, type PermissionKey } from '@cluberp/shared';
import { Errors } from '../errors/app-error.js';

export function requirePermission(permission: PermissionKey) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      next(Errors.tenantMissing());
      return;
    }
    if (!hasPermission(req.tenant.permissions, permission)) {
      next(Errors.forbidden(`Missing permission ${permission}.`));
      return;
    }
    next();
  };
}

export function requireAnyPermission(...permissions: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      next(Errors.tenantMissing());
      return;
    }
    if (!permissions.some((permission) => hasPermission(req.tenant!.permissions, permission))) {
      next(Errors.forbidden(`Missing permission ${permissions.join(' or ')}.`));
      return;
    }
    next();
  };
}
