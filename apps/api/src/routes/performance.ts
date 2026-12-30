import type { Router } from 'express';
import {
  createMeasurementUnitSchema,
  createOptionItemSchema,
  createOptionSetSchema,
  createParameterSchema,
  createPerformanceTargetSchema,
  createSportSchema,
  createTemplateSchema,
  injuryUpdateSchema,
  reverseMatchEventSchema,
  saveMatchRecordersSchema,
  saveMatchSquadSchema,
  submitAssessmentSchema,
  submitMatchEventSchema,
  updateMeasurementUnitSchema,
  updateOptionItemSchema,
  updateOptionSetSchema,
  updateParameterSchema,
  updatePerformanceTargetSchema,
  updateSportSchema,
  updateTemplateSchema,
  upsertAvailabilitySchema,
} from '@cluberp/shared';
import { requireAnyPermission, requirePermission } from '../middleware/authorize.js';
import {
  idOrCodeParamSchema,
  optionItemParamsSchema,
  routeParam,
  uuidIdParamSchema,
  validateBody,
  validateParams,
} from '../middleware/validate.js';
import * as config from '../services/performance-config.js';
import * as performance from '../services/performance.js';

const configRead = requireAnyPermission('config.view', 'performance.view', 'performance.administer');
const configWrite = requireAnyPermission('config.create', 'performance.administer');
const configEdit = requireAnyPermission('config.edit', 'performance.administer');
const configDelete = requireAnyPermission('config.delete', 'performance.administer');

export function registerPerformanceRoutes(tenant: Router) {
  tenant.get('/me/context', async (req, res, next) => {
    try {
      res.json(await performance.getMeContext(req.tenant!));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/coaching/dashboard', requirePermission('performance.view'), async (req, res, next) => {
    try {
      const squadId = typeof req.query.squadId === 'string' ? req.query.squadId : undefined;
      res.json(await performance.coachingDashboard(req.tenant!, squadId));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/players/:id/photo', requirePermission('players.view'), validateParams(idOrCodeParamSchema), async (req, res, next) => {
    try {
      const photo = await performance.getPlayerPhoto(req.tenant!, routeParam(req.params.id));
      res.setHeader('Content-Type', photo.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('ETag', photo.etag);
      if (req.header('if-none-match') === photo.etag) {
        res.status(304).end();
        return;
      }
      res.send(photo.buffer);
    } catch (error) {
      next(error);
    }
  });

  tenant.get(
    '/players/:id/performance',
    requirePermission('performance.view'),
    validateParams(idOrCodeParamSchema),
    async (req, res, next) => {
      try {
        res.json(await performance.getPlayerPerformance(req.tenant!, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.get('/sports', requireAnyPermission('config.view', 'performance.view', 'performance.administer', 'squads.view'), async (req, res, next) => {
    try {
      res.json(await config.listSports(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/sports', configWrite, validateBody(createSportSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.saveSport(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch('/sports/:id', configEdit, validateParams(uuidIdParamSchema), validateBody(updateSportSchema), async (req, res, next) => {
    try {
      res.json(await config.saveSport(req.tenant!, req.body, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.delete('/sports/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deleteSport(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/measurement-units', configRead, async (req, res, next) => {
    try {
      res.json(await config.listMeasurementUnits(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/measurement-units', configWrite, validateBody(createMeasurementUnitSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.saveMeasurementUnit(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/measurement-units/:id',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(updateMeasurementUnitSchema),
    async (req, res, next) => {
      try {
        res.json(await config.saveMeasurementUnit(req.tenant!, req.body, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete('/measurement-units/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deleteMeasurementUnit(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/option-sets', requireAnyPermission('config.view', 'performance.view', 'performance.administer', 'injuries.view', 'injuries.edit', 'medical.view'), async (req, res, next) => {
    try {
      res.json(await config.listOptionSets(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/option-sets', configWrite, validateBody(createOptionSetSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.saveOptionSet(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/option-sets/:id', configRead, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.getOptionSet(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/option-sets/:id',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(updateOptionSetSchema),
    async (req, res, next) => {
      try {
        res.json(await config.saveOptionSet(req.tenant!, req.body, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete('/option-sets/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deleteOptionSet(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.post(
    '/option-sets/:id/items',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(createOptionItemSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await config.saveOptionItem(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.patch(
    '/option-sets/:id/items/:itemId',
    configEdit,
    validateParams(optionItemParamsSchema),
    validateBody(updateOptionItemSchema),
    async (req, res, next) => {
      try {
        res.json(
          await config.saveOptionItem(req.tenant!, routeParam(req.params.id), req.body, routeParam(req.params.itemId)),
        );
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.get('/parameters', configRead, async (req, res, next) => {
    try {
      res.json(await config.listParameters(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/parameters', configWrite, validateBody(createParameterSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.createParameter(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/parameters/:id', configRead, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.getParameter(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/parameters/:id',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(updateParameterSchema),
    async (req, res, next) => {
      try {
        res.json(await config.updateParameter(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete('/parameters/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deleteParameter(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/templates', configRead, async (req, res, next) => {
    try {
      res.json(await config.listTemplates(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/templates', configWrite, validateBody(createTemplateSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.createTemplate(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/templates/:id', configRead, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.getTemplate(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/templates/:id',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(updateTemplateSchema),
    async (req, res, next) => {
      try {
        res.json(await config.updateTemplate(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete('/templates/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deleteTemplate(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/performance-targets', configRead, async (req, res, next) => {
    try {
      res.json(await config.listPerformanceTargets(req.tenant!));
    } catch (error) {
      next(error);
    }
  });
  tenant.post('/performance-targets', configWrite, validateBody(createPerformanceTargetSchema), async (req, res, next) => {
    try {
      res.status(201).json(await config.savePerformanceTarget(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.patch(
    '/performance-targets/:id',
    configEdit,
    validateParams(uuidIdParamSchema),
    validateBody(updatePerformanceTargetSchema),
    async (req, res, next) => {
      try {
        res.json(await config.savePerformanceTarget(req.tenant!, req.body, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.delete('/performance-targets/:id', configDelete, validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.deletePerformanceTarget(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get('/fixtures/:id/squad', requirePermission('fixtures.view'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await config.getMatchSquad(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });
  tenant.put(
    '/fixtures/:id/squad',
    requireAnyPermission('fixtures.edit', 'performance.administer'),
    validateParams(uuidIdParamSchema),
    validateBody(saveMatchSquadSchema),
    async (req, res, next) => {
      try {
        res.json(await config.saveMatchSquad(req.tenant!, routeParam(req.params.id), req.body.players));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.get(
    '/fixtures/:id/recorders',
    requirePermission('fixtures.view'),
    validateParams(uuidIdParamSchema),
    async (req, res, next) => {
      try {
        res.json(await config.getMatchRecorders(req.tenant!, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.put(
    '/fixtures/:id/recorders',
    requireAnyPermission('fixtures.edit', 'performance.administer'),
    validateParams(uuidIdParamSchema),
    validateBody(saveMatchRecordersSchema),
    async (req, res, next) => {
      try {
        res.json(await config.saveMatchRecorders(req.tenant!, routeParam(req.params.id), req.body.userIds));
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.post('/assessments', requirePermission('performance.create'), validateBody(submitAssessmentSchema), async (req, res, next) => {
    try {
      res.status(201).json(await performance.submitAssessment(req.tenant!, req.body));
    } catch (error) {
      next(error);
    }
  });
  tenant.get('/assessments/:id', requirePermission('performance.view'), validateParams(uuidIdParamSchema), async (req, res, next) => {
    try {
      res.json(await performance.getAssessment(req.tenant!, routeParam(req.params.id)));
    } catch (error) {
      next(error);
    }
  });

  tenant.get(
    '/fixtures/:id/performance-events',
    requirePermission('performance.view'),
    validateParams(uuidIdParamSchema),
    async (req, res, next) => {
      try {
        res.json(await performance.listMatchEvents(req.tenant!, routeParam(req.params.id)));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.post(
    '/fixtures/:id/performance-events',
    requirePermission('performance.create'),
    validateParams(uuidIdParamSchema),
    validateBody(submitMatchEventSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await performance.submitMatchEvent(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.post(
    '/performance-events/:id/reverse',
    requireAnyPermission('performance.create', 'performance.edit'),
    validateParams(uuidIdParamSchema),
    validateBody(reverseMatchEventSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await performance.reverseMatchEvent(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );

  tenant.put(
    '/players/:id/availability',
    requirePermission('performance.edit'),
    validateParams(idOrCodeParamSchema),
    validateBody(upsertAvailabilitySchema),
    async (req, res, next) => {
      try {
        res.json(await performance.upsertAvailability(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
  tenant.post(
    '/injuries/:id/updates',
    requirePermission('medical.edit'),
    validateParams(uuidIdParamSchema),
    validateBody(injuryUpdateSchema),
    async (req, res, next) => {
      try {
        res.status(201).json(await performance.addInjuryUpdate(req.tenant!, routeParam(req.params.id), req.body));
      } catch (error) {
        next(error);
      }
    },
  );
}
