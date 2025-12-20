import { createMiddleware } from 'hono/factory';
import { logger } from '../utils/logger';

export const pinoLogger = createMiddleware(async (c, next) => {
  const start = Date.now();
  const method = c.req.method;
  const url = c.req.path;
  const requestId = crypto.randomUUID();

  logger.info({ requestId, method, url }, 'Incoming Request');

  await next();

  const ms = Date.now() - start;
  const status = c.res.status;

  const logLevel = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';

  logger[logLevel]({
    requestId,
    method,
    url,
    status,
    duration: `${ms}ms`,
  }, 'Request Completed');
});