import pino from 'pino';
import { env } from '../config/env';

export const logger = pino({
  level: env.LOG_LEVEL,
  base: {
    service: env.SERVICE_NAME,
    instance: env.INSTANCE_ID,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['req.headers.authorization', 'token', '*.token', 'identity.token', 'identity.tokenHash'],
    censor: '[redacted]',
  },
});
