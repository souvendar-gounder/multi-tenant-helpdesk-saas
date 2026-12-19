import { createServer } from 'node:http';
import { env } from './config/env';
import { createApp } from './http/app';
import { logger } from './lib/logger';
import { createRedisClients } from './lib/redis';
import { AuthService } from './modules/auth/authService';
import { PresenceService } from './modules/presence/presenceService';
import { PresenceStore } from './modules/presence/presenceStore';
import { RealtimeDispatcher } from './modules/realtime/dispatcher';
import { publishEnvelope } from './modules/realtime/publisher';
import { RealtimeBus } from './modules/realtime/realtimeBus';
import { attachSocketServer } from './socket/server';
import { TicketAccessService } from './modules/tickets/ticketAccessService';
import type { PresenceEnvelope, RealtimeEnvelope } from './types/envelopes';

async function main(): Promise<void> {
  const { redis, subscriber } = createRedisClients();

  const auth = new AuthService();
  const ticketAccess = new TicketAccessService();
  const presenceStore = new PresenceStore(redis);
  const publish = (envelope: RealtimeEnvelope): Promise<void> => publishEnvelope(redis, envelope);
  const publishPresence = (envelope: PresenceEnvelope): Promise<void> => publish(envelope);
  const presence = new PresenceService(presenceStore, publishPresence);

  const app = createApp({ auth, presence, redis });
  const httpServer = createServer(app);
  const io = attachSocketServer(httpServer, { auth, ticketAccess, presence, publish });

  const dispatcher = new RealtimeDispatcher(io);
  const bus = new RealtimeBus(subscriber, dispatcher);

  const cachePruner = setInterval(() => {
    auth.prune();
    ticketAccess.prune();
  }, 30_000);
  cachePruner.unref();

  const presenceSweeper = setInterval(() => {
    void presence.sweep().catch((error: unknown) => {
      logger.error({ err: error }, 'Presence sweep failed');
    });
  }, env.PRESENCE_SWEEP_INTERVAL_MS);
  presenceSweeper.unref();

  httpServer.listen(env.PORT, env.HOST, () => {
    logger.info(
      {
        host: env.HOST,
        port: env.PORT,
        socketPath: env.SOCKET_PATH,
        corsOrigins: env.corsOrigins,
        redisUrl: env.REDIS_URL,
        laravelApiUrl: env.LARAVEL_API_URL,
      },
      'Realtime service listening',
    );
  });

  void bus.start().catch((error: unknown) => {
    logger.error({ err: error }, 'Failed to subscribe to realtime channels');
  });

  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    logger.info({ signal }, 'Shutting down realtime service');

    clearInterval(cachePruner);
    clearInterval(presenceSweeper);
    bus.stop();

    const sockets = [...io.sockets.sockets.values()];
    await Promise.allSettled(sockets.map((socket) => presence.unregister(socket)));

    await new Promise<void>((resolve) => {
      io.close(() => {
        resolve();
      });
    });

    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => {
          resolve();
        });
      });
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 100);
    });

    redis.disconnect();
    subscriber.disconnect();

    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection');
  });

  process.on('uncaughtException', (error) => {
    logger.fatal({ err: error }, 'Uncaught exception');
    void shutdown('SIGTERM');
  });
}

void main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'Failed to start realtime service');
  process.exit(1);
});
