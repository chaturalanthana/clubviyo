import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { ErrorCode, NAMED_REGISTRIES } from '@cluberp/shared';
import { loadConfig } from './config.js';
import { getCorrelationId } from './context/als.js';
import { correlationMiddleware } from './middleware/correlation.js';
import { errorHandler } from './middleware/error-handler.js';
import { authenticate } from './middleware/authenticate.js';
import { resolveTenant } from './middleware/tenant.js';
import { requireAnyPermission, requirePermission } from './middleware/authorize.js';
import { idOrCodeParamSchema, routeParam, uuidIdParamSchema, validateBody, validateParams } from './middleware/validate.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { platformRouter } from './routes/platform.js';
import { registerPerformanceRoutes } from './routes/performance.js';
import { registerSyncRoutes } from './routes/sync.js';
import {
  assignSubscriptionSchema,
  attendanceSchema,
  broadcastSchema,
  createMembershipPlanSchema,
  createNamedRecordSchema,
  createSeasonSchema,
  expenseSchema,
  fixtureSchema,
  incomeSchema,
  injurySchema,
  matchResultSchema,
  memberSchema,
  notificationProvidersSchema,
  notificationTemplateSchema,
  playerSchema,
  recordPaymentSchema,
  removeMembersSchema,
  renewSubscriptionsSchema,
  setMembersStatusSchema,
  squadSchema,
  squadPlayersSchema,
  staffSchema,
  trainingSessionSchema,
  updateClubSettingsSchema,
  updateExpenseSchema,
  updateFixtureSchema,
  updateIncomeSchema,
  updateInjurySchema,
  updateMembershipPlanSchema,
  updateNamedRecordSchema,
  updateSeasonSchema,
  updateSquadSchema,
} from '@cluberp/shared';
import { createUserRequestSchema, updateUserRequestSchema, updateUserStatusRequestSchema } from '@cluberp/shared';
import * as club from './services/club.js';
import * as users from './services/users.js';
import * as rolesService from './services/roles.js';
import * as documentEmail from './services/document-email.js';
import * as documentTemplates from './services/document-templates.js';
import * as notifications from './services/notifications.js';
import { Errors } from './errors/app-error.js';

export function createApp() {
  const config = loadConfig();
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());
  app.use(correlationMiddleware);

  const authLimiter = rateLimit({
    windowMs: 60_000,
    limit: config.isTest ? 1000 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        code: ErrorCode.RATE_LIMITED,
        message: 'Too many requests. Try again shortly.',
        correlationId: getCorrelationId(),
      });
    },
  });

  app.use(healthRouter);
  app.use('/v1', healthRouter);
  app.use('/v1/auth', authLimiter, authRouter);
  app.use('/v1/platform', authLimiter, platformRouter);

  const tenant = express.Router();
  tenant.use(authenticate, resolveTenant);

  tenant.get('/dashboard', requirePermission('dashboard.view'), async (req, res, next) => {
    try {
      res.json(await club.dashboard(req.tenant!));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/settings/club', requirePermission('config.view'), async (req, res, next) => {
    try {
      res.json(await club.getClubSettings(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/settings/club', requirePermission('config.administer'), validateBody(updateClubSettingsSchema), async (req, res, next) => {
    try {
      res.json(await club.updateClubSettings(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/settings/document-templates', async (req, res, next) => {
    try {
      res.json(await documentTemplates.getDocumentTemplates(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.put(
    '/settings/document-templates',
    requirePermission('config.administer'),
    validateBody(documentTemplates.saveDocumentTemplateSchema),
    async (req, res, next) => {
      try {
        res.json(await documentTemplates.saveDocumentTemplate(req.tenant!, req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.put(
    '/settings/document-templates/custom',
    requirePermission('config.administer'),
    validateBody(documentTemplates.saveCustomDocumentSchema),
    async (req, res, next) => {
      try {
        res.json(await documentTemplates.saveCustomDocument(req.tenant!, req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete(
    '/settings/document-templates/custom/:id',
    requirePermission('config.administer'),
    async (req, res, next) => {
      try {
        res.json(await documentTemplates.deleteCustomDocument(req.tenant!, String(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.patch(
    '/settings/notifications',
    requirePermission('notifications.administer'),
    validateBody(notificationProvidersSchema),
    async (req, res, next) => {
      try {
        res.json(await club.updateClubSettings(req.tenant!, req.body));
      } catch (error) {
        next(error);
      }
    },
  );

  const coachingRegistries = new Set([
    'age-groups',
    'player-positions',
    'competitions',
    'venues',
    'opposition-teams',
    'staff-roles',
    'injury-types',
  ]);

  for (const registry of NAMED_REGISTRIES) {
    const readRegistry = coachingRegistries.has(registry.key)
      ? requireAnyPermission('config.view', 'players.view', 'squads.view', 'training.view', 'fixtures.view', 'performance.view')
      : requirePermission('config.view');
    tenant.get(`/${registry.key}`, readRegistry, async (req, res, next) => {
      try {
        res.json(await club.listNamed(req.tenant!, registry.key, req.query as Record<string, unknown>));
      } catch (error) {
        next(error);
      }
    });
    tenant.get(`/${registry.key}/next-code`, requirePermission('config.view'), async (req, res, next) => {
      try {
        res.json(await club.nextNamedCode(req.tenant!, registry.key));
      } catch (error) {
        next(error);
      }
    });
    tenant.post(`/${registry.key}`, requirePermission('config.create'), validateBody(createNamedRecordSchema), async (req, res, next) => {
      try {
        res.status(201).json(await club.createNamed(req.tenant!, registry.key, req.body.name));
      } catch (error) {
        next(error);
      }
    });
    tenant.patch(
      `/${registry.key}/:id`,
      requirePermission('config.edit'),
      validateParams(uuidIdParamSchema),
      validateBody(updateNamedRecordSchema),
      async (req, res, next) => {
        try {
          res.json(await club.updateNamed(req.tenant!, registry.key, routeParam(req.params.id), req.body));
        } catch (error) {
          next(error);
        }
      },
    );
    tenant.delete(`/${registry.key}/:id`, requirePermission('config.delete'), validateParams(uuidIdParamSchema), async (req, res, next) => {
      try {
        const kept = await club.deleteNamed(req.tenant!, registry.key, routeParam(req.params.id));
        if (kept) res.json(kept);
        else res.status(204).end();
      } catch (error) {
        next(error);
      }
    });
  }

  tenant.get('/seasons', requirePermission('config.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listSeasons(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/seasons', requirePermission('config.create'), validateBody(createSeasonSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveSeason(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/seasons/:id', requirePermission('config.edit'), validateParams(uuidIdParamSchema), validateBody(updateSeasonSchema), async (req, res, next) => {
    try {
      res.json(await club.saveSeason(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/membership-plans', requirePermission('config.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listPlans(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/membership-plans', requirePermission('config.create'), validateBody(createMembershipPlanSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.savePlan(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/membership-plans/:id', requirePermission('config.edit'), validateParams(uuidIdParamSchema), validateBody(updateMembershipPlanSchema), async (req, res, next) => {
    try {
      res.json(await club.savePlan(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/users', requirePermission('users.view'), async (req, res, next) => {
    try {
      res.json(await users.listUsers(req.tenant!, req.query as Record<string, unknown>));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/roles', requirePermission('users.view'), async (req, res, next) => {
    try {
      res.json({ items: await rolesService.listRoles(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/roles', requirePermission('users.administer'), async (req, res, next) => {
    try {
      res.status(201).json(await rolesService.saveRole(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/roles/:id', requirePermission('users.administer'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await rolesService.saveRole(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.delete('/roles/:id', requirePermission('users.administer'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await rolesService.deleteRole(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/users', requirePermission('users.administer'), validateBody(createUserRequestSchema), async (req, res, next) => {
    try {
      res.status(201).json(await users.createUser(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/users/:id', requirePermission('users.administer'), validateParams(uuidIdParamSchema), validateBody(updateUserRequestSchema), async (req, res, next) => {
    try {
      res.json(await users.updateUser(req.tenant!, routeParam(req.params.id), req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.delete('/users/:id', requirePermission('users.administer'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await users.deleteUser(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/users/:id/status',
    requirePermission('users.administer'),
    validateParams(uuidIdParamSchema),
    validateBody(updateUserStatusRequestSchema),
    async (req, res, next) => {
      try {
        res.json(await users.setUserStatus(req.tenant!, routeParam(req.params.id), req.body.status));
      } catch (error) {
        next(error);
      }
    },
  );

  registerPerformanceRoutes(tenant);
  registerSyncRoutes(tenant);

  tenant.get('/players', requirePermission('players.view'), async (req, res, next) => {
    try {
      res.json(await club.listPlayers(req.tenant!, req.query as Record<string, unknown>));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/players/:id', requirePermission('players.view'), validateParams(idOrCodeParamSchema), async (req, res, next) => {
    try {
      res.json(await club.getPlayer(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/players', requirePermission('players.create'), validateBody(playerSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.savePlayer(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/players/:id', requirePermission('players.edit'), validateParams(idOrCodeParamSchema), validateBody(playerSchema), async (req, res, next) => {
    try {
      res.json(await club.savePlayer(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/squads', requirePermission('squads.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listSquads(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/squads', requirePermission('squads.create'), validateBody(squadSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveSquad(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/squads/:id', requirePermission('squads.view'), validateParams(idOrCodeParamSchema), async (req, res, next) => {
    try {
      res.json(await club.getSquad(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.put('/squads/:id/players', requirePermission('squads.edit'), validateParams(idOrCodeParamSchema), validateBody(squadPlayersSchema), async (req, res, next) => {
    try {
      res.json(await club.setSquadPlayers(req.tenant!, routeParam(req.params.id), req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/squads/:id', requirePermission('squads.edit'), validateParams(uuidIdParamSchema), validateBody(updateSquadSchema), async (req, res, next) => {
    try {
      res.json(await club.saveSquad(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/staff', requirePermission('staff.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listStaff(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/staff/:id', requirePermission('staff.view'), validateParams(idOrCodeParamSchema), async (req, res, next) => {
    try {
      res.json(await club.getStaff(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/staff', requirePermission('staff.create'), validateBody(staffSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveStaff(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/staff/:id', requirePermission('staff.edit'), validateParams(idOrCodeParamSchema), validateBody(staffSchema), async (req, res, next) => {
    try {
      res.json(await club.saveStaff(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/fixtures', requirePermission('fixtures.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listFixtures(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/fixtures', requirePermission('fixtures.create'), validateBody(fixtureSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveFixture(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/fixtures/:id', requirePermission('fixtures.edit'), validateParams(uuidIdParamSchema), validateBody(updateFixtureSchema), async (req, res, next) => {
    try {
      res.json(await club.saveFixture(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post(
    '/fixtures/:id/result',
    requirePermission('fixtures.edit'),
    validateParams(uuidIdParamSchema),
    validateBody(matchResultSchema),
    async (req, res, next) => {
      try {
        res.json(await club.saveMatchResult(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.get('/training', requirePermission('training.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listTraining(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/training', requirePermission('training.create'), validateBody(trainingSessionSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveTraining(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/training/:id/attendance', requirePermission('training.view'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json({ items: await club.getAttendance(req.tenant!, routeParam(req.params.id)) });
    } catch (error) {
      next(error);
    }
  });
  tenant.put(
    '/training/:id/attendance',
    requirePermission('training.edit'),
    validateParams(uuidIdParamSchema),
    validateBody(attendanceSchema),
    async (req, res, next) => {
      try {
        res.json(
          await club.saveAttendance(
            req.tenant!,
            routeParam(req.params.id),
            req.body.records as Array<{
              playerId: string;
              status: string;
              remarks?: string | null;
              expectedUpdatedAt?: string | null;
            }>,
          ),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.get('/injuries', requirePermission('injuries.view'), async (req, res, next) => {
    try {
      res.json({ items: await club.listInjuries(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/injuries', requirePermission('injuries.create'), validateBody(injurySchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveInjury(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/injuries/:id', requirePermission('injuries.edit'), validateParams(uuidIdParamSchema), validateBody(updateInjurySchema), async (req, res, next) => {
    try {
      res.json(await club.saveInjury(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/members/subscription-options', requirePermission('members.view'), async (req, res, next) => {
    try {
      res.json(await club.listSubscriptionOptions(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post(
    '/members/subscriptions/renew',
    requirePermission('members.edit'),
    validateBody(renewSubscriptionsSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await club.renewMemberSubscriptions(req.tenant!, req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.post('/members/status', requirePermission('members.edit'), validateBody(setMembersStatusSchema), async (req, res, next) => {
    try {
      res.json(await club.setMembersStatus(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/members/remove', requirePermission('members.delete'), validateBody(removeMembersSchema), async (req, res, next) => {
    try {
      res.json(await club.removeMembers(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/members', requirePermission('members.view'), async (req, res, next) => {
    try {
      res.json(await club.listMembers(req.tenant!, req.query as Record<string, unknown>));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/members/export', requirePermission('members.export'), async (req, res, next) => {
    try {
      const csv = await club.exportMembersCsv(req.tenant!);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="members.csv"');
      res.send(csv);
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/members/import', requirePermission('members.create'), async (req, res, next) => {
    try {
      const csv = typeof req.body?.csv === 'string' ? req.body.csv : '';
      if (!csv) throw Errors.validation('CSV content is required.');
      res.json(await club.importMembers(req.tenant!, csv));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/members/:id', requirePermission('members.view'), validateParams(idOrCodeParamSchema), async (req, res, next) => {
    try {
      res.json(await club.getMember(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/members', requirePermission('members.create'), validateBody(memberSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.saveMember(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/members/:id', requirePermission('members.edit'), validateParams(idOrCodeParamSchema), validateBody(memberSchema), async (req, res, next) => {
    try {
      res.json(await club.saveMember(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post(
    '/members/:id/subscriptions',
    requirePermission('members.edit'),
    validateParams(uuidIdParamSchema),
    validateBody(assignSubscriptionSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await club.assignSubscription(req.tenant!, routeParam(req.params.id), req.body.planId, req.body.startDate));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.post('/dues/:id/pay', requirePermission('members.edit'), validateParams(uuidIdParamSchema), validateBody(recordPaymentSchema), async (req, res, next) => {
    try {
      res.json(await club.payDue(req.tenant!, routeParam(req.params.id), req.body));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/income', requirePermission('income.view'), async (req, res, next) => {
    try {
      res.json(await club.listIncome(req.tenant!, req.query as Record<string, unknown>));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/income', requirePermission('income.create'), validateBody(incomeSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.createIncome(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/income/:id', requirePermission('income.edit'), validateParams(uuidIdParamSchema), validateBody(updateIncomeSchema), async (req, res, next) => {
    try {
      res.json(await club.updateIncome(req.tenant!, routeParam(req.params.id), req.body));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/expenses', requirePermission('expenses.view'), async (req, res, next) => {
    try {
      res.json(await club.listExpenses(req.tenant!, req.query as Record<string, unknown>));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/expenses', requirePermission('expenses.create'), validateBody(expenseSchema), async (req, res, next) => {
    try {
      res.status(201).json(await club.createExpense(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/expenses/:id', requirePermission('expenses.edit'), validateParams(uuidIdParamSchema), validateBody(updateExpenseSchema), async (req, res, next) => {
    try {
      res.json(await club.updateExpense(req.tenant!, routeParam(req.params.id), req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/expenses/:id/approve', requirePermission('expenses.approve'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await club.setExpenseStatus(req.tenant!, routeParam(req.params.id), 'approved'));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/expenses/:id/reject', requirePermission('expenses.approve'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await club.setExpenseStatus(req.tenant!, routeParam(req.params.id), 'rejected'));
    } catch (error) {
      next(error);
    }
  });

  tenant.post('/messaging/send-document-email', validateBody(documentEmail.sendDocumentEmailSchema), async (req, res, next) => {
    try {
      res.json(await documentEmail.sendDocumentEmail(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/reports/:kind', requirePermission('reports.view'), async (req, res, next) => {
    try {
      res.json(await club.reports(req.tenant!, routeParam(req.params.kind)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/notifications/templates', requirePermission('notifications.view'), async (req, res, next) => {
    try {
      res.json({ items: await notifications.listTemplates(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/notifications/templates', requirePermission('notifications.edit'), validateBody(notificationTemplateSchema), async (req, res, next) => {
    try {
      res.status(201).json(await notifications.saveTemplate(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/notifications/broadcast', requirePermission('notifications.create'), validateBody(broadcastSchema), async (req, res, next) => {
    try {
      res.json(await notifications.broadcast(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/notifications/outbox', requirePermission('notifications.view'), async (req, res, next) => {
    try {
      res.json({ items: await notifications.listOutbox(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/notifications/log', requirePermission('notifications.view'), async (req, res, next) => {
    try {
      res.json({ items: await notifications.listLog(req.tenant!) });
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/notifications/outbox/:id/retry', requirePermission('notifications.administer'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await notifications.retryOutbox(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  app.use('/v1', tenant);

  app.use((_req, res) => {
    res.status(404).json({
      code: ErrorCode.NOT_FOUND,
      message: 'Route not found.',
      correlationId: getCorrelationId(),
    });
  });
  app.use(errorHandler);
  return app;
}
