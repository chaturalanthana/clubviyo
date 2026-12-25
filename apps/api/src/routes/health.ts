import { Router } from 'express';
import { pingDatabase } from '../db/health.js';

export const healthRouter = Router();

healthRouter.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

healthRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

healthRouter.get('/readyz', async (_req, res, next) => {
  try {
    await pingDatabase();
    res.json({ status: 'ready' });
  } catch (error) {
    next(error);
  }
});
