import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: {
    paths: ['password', 'req.headers.authorization', 'req.headers.cookie', '*.password', '*.refreshToken'],
    remove: true,
  },
});
