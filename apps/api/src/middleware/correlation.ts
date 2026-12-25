import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { CORRELATION_HEADER } from '@cluberp/shared';
import { requestContext } from '../context/als.js';
import { resolveClientIp } from '../lib/client-ip.js';

export function correlationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.header(CORRELATION_HEADER);
  const correlationId = inbound && inbound.length <= 128 ? inbound : randomUUID();
  res.setHeader(CORRELATION_HEADER, correlationId);
  requestContext.run(
    {
      correlationId,
      clientIp: resolveClientIp(req),
      userAgent: req.header('user-agent') ?? undefined,
    },
    () => next(),
  );
}
