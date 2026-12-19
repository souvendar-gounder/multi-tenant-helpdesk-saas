import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { companyRoom, userRoom } from '../lib/roomNames';
import type { AuthService } from '../modules/auth/authService';
import type { PresenceService } from '../modules/presence/presenceService';
import type { TicketAccessService } from '../modules/tickets/ticketAccessService';
import { TokenBucket } from '../modules/socket/rateLimiter';
import {
  cleanupSocket,
  registerSocketHandlers,
  type SocketHandlerDependencies,
} from '../modules/socket/socketHandlers';
import type { RealtimeEnvelope } from '../types/envelopes';
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
  SocketRuntimeState,
  TypedServer,
  TypedSocket,
} from '../types/events';

export interface SocketServerDependencies {
  auth: AuthService;
  ticketAccess: TicketAccessService;
  presence: PresenceService;
  publish: (envelope: RealtimeEnvelope) => Promise<void>;
}

function extractToken(socket: TypedSocket): string {
  const auth = socket.handshake.auth as unknown;

  if (typeof auth === 'object' && auth !== null) {
    const token = (auth as { token?: unknown }).token;

    if (typeof token === 'string' && token.trim().length > 0) {
      return token;
    }
  }

  const header = socket.handshake.headers.authorization;

  if (typeof header === 'string' && header.trim().length > 0) {
    return header;
  }

  throw new AppError('UNAUTHORIZED', 'Missing access token.', 401);
}

function createSocketState(): SocketRuntimeState {
  return {
    authorizedTickets: new Set<number>(),
    chatBucket: new TokenBucket(
      env.CHAT_RATE_LIMIT_PER_MINUTE,
      env.CHAT_RATE_LIMIT_PER_MINUTE / 60_000,
    ),
    typingTimers: new Map<number, NodeJS.Timeout>(),
    lastTypingSentAt: new Map<number, number>(),
  };
}

export function attachSocketServer(
  httpServer: HttpServer,
  deps: SocketServerDependencies,
): TypedServer {
  const io: TypedServer = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
    path: env.SOCKET_PATH,
    cors: {
      origin: env.corsOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    maxHttpBufferSize: 1_000_000,
    pingInterval: 20_000,
    pingTimeout: 25_000,
  });

  const handlerDeps: SocketHandlerDependencies = {
    ticketAccess: deps.ticketAccess,
    presence: deps.presence,
    publish: deps.publish,
  };

  io.use((socket, next) => {
    void (async () => {
      try {
        const identity = await deps.auth.verify(extractToken(socket));
        socket.data.identity = identity;
        socket.data.state = createSocketState();
        next();
      } catch (error) {
        const appError = error instanceof AppError
          ? error
          : new AppError('UNAUTHORIZED', 'Authentication failed.', 401);

        logger.warn(
          { err: error, socketId: socket.id, code: appError.code },
          'Socket authentication failed',
        );

        const socketError = new Error(appError.message) as Error & { data?: { code: string } };
        socketError.data = { code: appError.code };
        next(socketError);
      }
    })();
  });

  io.on('connection', (socket) => {
    const identity = socket.data.identity;

    socket.join(companyRoom(identity.companyId));
    socket.join(userRoom(identity.companyId, identity.userId));

    registerSocketHandlers(socket, handlerDeps);

    socket.on('disconnect', (reason) => {
      void cleanupSocket(socket, handlerDeps).catch((error: unknown) => {
        logger.error({ err: error, socketId: socket.id }, 'Failed to clean up socket state');
      });

      logger.info(
        {
          socketId: socket.id,
          userId: identity.userId,
          companyId: identity.companyId,
          reason,
        },
        'Socket disconnected',
      );
    });

    void deps.presence
      .register(socket)
      .then((onlineUserIds) => {
        if (!socket.connected) {
          return;
        }

        socket.emit('connection:ready', {
          user: deps.auth.toPublic(identity),
          companyId: identity.companyId,
          onlineUserIds,
          heartbeatIntervalMs: env.PRESENCE_HEARTBEAT_MS,
        });
      })
      .catch((error: unknown) => {
        logger.error({ err: error, socketId: socket.id }, 'Failed to register presence');
        socket.emit('server:error', {
          code: 'PRESENCE_ERROR',
          message: 'Failed to initialize presence tracking.',
        });
      });

    logger.info(
      {
        socketId: socket.id,
        userId: identity.userId,
        companyId: identity.companyId,
        roles: identity.roles,
      },
      'Socket connected',
    );
  });

  return io;
}
