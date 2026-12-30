import type { NextFunction, Request, Response } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { Errors } from '../errors/app-error.js';

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidIdParamSchema = z.object({
  id: z.string().regex(UUID_LIKE_RE),
});

export const optionItemParamsSchema = uuidIdParamSchema.extend({
  itemId: z.string().regex(UUID_LIKE_RE),
});

export const idOrCodeParamSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export function routeParam(value: string | string[] | undefined): string {
  if (typeof value === 'string' && value.length > 0) return value;
  throw Errors.validation('Request path is invalid.');
}

function fieldsFromZod(error: {
  flatten: () => { fieldErrors: Record<string, string[] | undefined>; formErrors: string[] };
}) {
  const flat = error.flatten();
  const fields: Record<string, string> = {};
  for (const [key, messages] of Object.entries(flat.fieldErrors)) {
    if (messages?.[0]) fields[key] = messages[0];
  }
  if (flat.formErrors[0] && !fields._root) fields._root = flat.formErrors[0];
  return fields;
}

function bodyMessage(fields: Record<string, string>): string {
  const [key, message] = fields._root ? ['_root', fields._root] : (Object.entries(fields)[0] ?? []);
  if (!key || !message) return 'Request body is invalid.';
  if (message !== 'Required') return message;
  return key === '_root' ? 'Request body is required.' : `${key} is required.`;
}

export function validateBody(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const fields = fieldsFromZod(result.error);
      next(Errors.validation(bodyMessage(fields), fields));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      next(Errors.validation('Query is invalid.', fieldsFromZod(result.error)));
      return;
    }
    Object.defineProperty(req, 'query', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: result.data,
    });
    next();
  };
}

export function validateParams(schema: ZodTypeAny) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      next(Errors.validation('Request path is invalid.', fieldsFromZod(result.error)));
      return;
    }
    req.params = result.data as Request['params'];
    next();
  };
}
