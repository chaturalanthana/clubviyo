import type { NextFunction, Request, Response } from 'express';
import { ErrorCode } from '@cluberp/shared';
import { getCorrelationId } from '../context/als.js';
import { toClientError } from '../errors/client-error.js';
import { logger } from '../lib/logger.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const correlationId = getCorrelationId();
  const clientError = toClientError(err);
  if (clientError) {
    res.status(clientError.status).json(clientError.toBody(correlationId));
    return;
  }
  logger.error({ err, correlationId }, 'Unhandled error');
  res.status(500).json({
    code: ErrorCode.INTERNAL,
    message: 'An unexpected error occurred.',
    correlationId,
  });
}
