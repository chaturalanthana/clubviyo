import type { NextFunction, Request, Response } from 'express';
import { ErrorCode } from '@cluberp/shared';
import { getCorrelationId } from '../context/als.js';
import { AppError } from '../errors/app-error.js';
import { logger } from '../lib/logger.js';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const correlationId = getCorrelationId();
  if (err instanceof AppError) {
    res.status(err.status).json(err.toBody(correlationId));
    return;
  }
  logger.error({ err, correlationId }, 'Unhandled error');
  const detail = err instanceof Error ? err.message : 'Unknown error';
  res.status(500).json({
    code: ErrorCode.INTERNAL,
    message: process.env.NODE_ENV === 'production' ? 'An unexpected error occurred.' : detail,
    correlationId,
  });
}
