import { z } from 'zod';
import { ASSIGNABLE_ROLE_KEYS, isPermissionKey } from './permissions.js';
import { recordStatusSchema } from './master-data.js';

export const userListItemSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  roleKey: z.string(),
  roleName: z.string(),
  membershipId: z.string().uuid(),
  status: recordStatusSchema,
  permissions: z.array(z.string()),
  squadScope: z.enum(['all', 'assigned']),
  createdAt: z.string(),
});

export type UserListItem = z.infer<typeof userListItemSchema>;

export const createUserRequestSchema = z
  .object({
    email: z.string().email().max(320),
    displayName: z.string().trim().min(1).max(120),
    password: z.string().min(10).max(200),
    roleKey: z.enum(ASSIGNABLE_ROLE_KEYS),
    permissions: z.array(z.string().refine(isPermissionKey)).optional(),
    squadScope: z.enum(['all', 'assigned']).optional(),
  })
  .strict();

export const updateUserRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    roleKey: z.enum(ASSIGNABLE_ROLE_KEYS).optional(),
    permissions: z.array(z.string().refine(isPermissionKey)).optional(),
    password: z.string().min(10).max(200).optional(),
    squadScope: z.enum(['all', 'assigned']).optional(),
  })
  .strict();

export const updateUserStatusRequestSchema = z.object({ status: recordStatusSchema }).strict();

export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;
