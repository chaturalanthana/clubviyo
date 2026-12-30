import type { Router } from 'express';
import { syncTransactionsRequestSchema } from '@cluberp/shared';
import { uuidIdParamSchema, routeParam, validateBody, validateParams } from '../middleware/validate.js';
import * as sync from '../services/sync.js';

export function registerSyncRoutes(tenant: Router) {
  tenant.get('/sync/config', async (req, res, next) => {
    try {
      const since = typeof req.query.since === 'string' ? req.query.since : undefined;
      res.json(await sync.pullConfig(req.tenant!, since));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/sync/squads/:id', validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      const since = typeof req.query.since === 'string' ? req.query.since : undefined;
      res.json(await sync.pullSquad(req.tenant!, routeParam(req.params.id), since));
    } catch (error) {
      next(error);
    }
  });

  tenant.post('/sync/transactions', validateBody(syncTransactionsRequestSchema), async (req, res, next) => {
    try {
      res.json(await sync.applyTransactions(req.tenant!, req.body.transactions));
    } catch (error) {
      next(error);
    }
  });
}
