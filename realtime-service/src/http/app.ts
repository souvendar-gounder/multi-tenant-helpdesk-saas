import cors from 'cors';
import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import helmet from 'helmet';
import type { Redis } from 'ioredis';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { companyRoom } from '../lib/roomNames';
import type { AuthService } from '../modules/auth/authService';
import type { PresenceService } from '../modules/presence/presenceService';

export interface HttpAppDependencies {
  auth: AuthService;
  presence: PresenceService;
  redis: Redis;
}

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

function asyncHandler(handler: AsyncHandler): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}

function readBearer(header: string | undefined): string {
  if (typeof header !== 'string' || header.trim().length === 0) {
    throw new AppError('UNAUTHORIZED', 'Missing Authorization header.', 401);
  }

  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1];

  if (token === undefined) {
    throw new AppError('UNAUTHORIZED', 'Invalid Authorization header.', 401);
  }

  return token;
}

async function probeLaravel(): Promise<'up' | 'down'> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);

  try {
    const origin = new URL(env.LARAVEL_API_URL).origin;
    const response = await fetch(`${origin}/up`, { signal: controller.signal });
    return response.ok ? 'up' : 'down';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timeout);
  }
}

export function createApp(deps: HttpAppDependencies): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(helmet());
  app.use(cors({ origin: env.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: env.SERVICE_NAME,
      version: env.SERVICE_VERSION,
      instance: env.INSTANCE_ID,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get(
    '/ready',
    asyncHandler(async (_req, res) => {
      let redisUp = false;

      try {
        redisUp = (await deps.redis.ping()) === 'PONG';
      } catch (error) {
        logger.warn({ err: error }, 'Redis readiness check failed');
      }

      const laravel = await probeLaravel();
      const ready = redisUp && laravel === 'up';

      res.status(ready ? 200 : 503).json({
        status: ready ? 'ok' : 'unavailable',
        checks: {
          redis: redisUp ? 'up' : 'down',
          laravel,
        },
        timestamp: new Date().toISOString(),
      });
    }),
  );

  app.get(
    '/auth/check',
    asyncHandler(async (req, res) => {
      const token = readBearer(req.headers.authorization);
      const identity = await deps.auth.verify(token);

      let onlineUserIds: number[] = [];

      try {
        onlineUserIds = await deps.presence.sync(identity.companyId);
      } catch (error) {
        logger.warn({ err: error }, 'Failed to load presence snapshot for auth check');
      }

      res.json({
        data: {
          user: deps.auth.toPublic(identity),
          companyId: identity.companyId,
          onlineUserIds,
          channels: {
            company: companyRoom(identity.companyId),
          },
        },
      });
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof AppError) {
      const body: { error: { code: string; message: string; details?: unknown } } = {
        error: { code: error.code, message: error.message },
      };

      if (error.details !== undefined) {
        body.error.details = error.details;
      }

      res.status(error.status).json(body);
      return;
    }

    logger.error({ err: error }, 'Unhandled HTTP error');
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected error.' } });
  };

  app.use(errorHandler);

  return app;
}
