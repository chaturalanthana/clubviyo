import { AsyncLocalStorage } from 'node:async_hooks';
import type { TenantContext } from './tenant.js';

export type RequestContext = {
  correlationId: string;
  clientIp?: string;
  userAgent?: string;
  tenant?: TenantContext;
};

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function getRequestContext(): RequestContext | undefined {
  return requestContext.getStore();
}

export function getCorrelationId(): string {
  return requestContext.getStore()?.correlationId ?? 'unscoped';
}
