import { z } from 'zod';

export const platformLoginRequestSchema = z
  .object({
    email: z.string().email().max(320),
    password: z.string().min(8).max(200),
  })
  .strict();

export const platformCreateTenantRequestSchema = z
  .object({
    tenantName: z.string().trim().min(2).max(120),
    displayName: z.string().trim().min(1).max(120),
    email: z.string().email().max(320),
    password: z.string().min(10).max(200),
  })
  .strict();

export const platformUpdateTenantStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended']),
  })
  .strict();

export type PlatformLoginRequest = z.infer<typeof platformLoginRequestSchema>;
export type PlatformCreateTenantRequest = z.infer<typeof platformCreateTenantRequestSchema>;

export type PlatformMeResponse = {
  admin: { id: string; email: string; displayName: string };
};

export type PlatformTenantListItem = {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: string;
};
