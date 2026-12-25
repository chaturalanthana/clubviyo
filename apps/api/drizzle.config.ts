import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://cluberp:cluberp@127.0.0.1:54329/cluberp',
  },
  strict: true,
  verbose: true,
});
