import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('0.0.0.0'),
  API_PORT: z.coerce.number().int().default(3001),
  WEB_ORIGIN: z.string().default('http://localhost:5175'),
  EMAIL_APP_URL: z.string().default('http://localhost:5175'),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  LOG_LEVEL: z.string().default('info'),
  RESEND_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  RESEND_FROM: z.string().default('ClubERP <alerts@cluberp.local>'),
  SMS_API_URL: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  SMS_API_KEY: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  SMS_SENDER_ID: z.string().default('CLUBERP'),
  STORAGE_DRIVER: z.enum(['memory', 'local']).default('local'),
});

export type AppConfig = z.infer<typeof envSchema> & {
  isProd: boolean;
  isTest: boolean;
};

let cached: AppConfig | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cached && env === process.env) return cached;
  const parsed = envSchema.parse(env);
  const config: AppConfig = {
    ...parsed,
    isProd: parsed.NODE_ENV === 'production',
    isTest: parsed.NODE_ENV === 'test',
  };
  if (env === process.env) cached = config;
  return config;
}
