import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { runMigrations } from './db/migrate.js';
import { logger } from './lib/logger.js';

const config = loadConfig();

if (config.NODE_ENV === 'development') {
  await runMigrations(config.DATABASE_URL);
}

const app = createApp();
const server = app.listen(config.API_PORT, config.API_HOST, () => {
  logger.info({ port: config.API_PORT }, 'API listening');
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
