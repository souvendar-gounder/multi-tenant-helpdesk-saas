import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { laravelRequest } from '../../lib/http';
import { logger } from '../../lib/logger';
import { ticketAgentsRoom, ticketRoom } from '../../lib/roomNames';
import {
  laravelMessageResponseSchema,
  type LaravelMessageResource,
  type LaravelUserResource,
  type PublicIdentity,
} from '../../types/auth';
import type { ChatMessage, RealtimeEnvelope, TypingEnvelope } from '../../types/envelopes';
import type { TypedSocket } from '../../types/events';
import type { PresenceService } from '../presence/presenceService';
import type { TicketAccessService } from '../tickets/ticketAccessService';
import { respond } from './respond';

export interface SocketHandlerDependencies {
  ticketAccess: TicketAccessService;
  presence: PresenceService;
  publish: (envelope: RealtimeEnvelope) => Promise<void>;
}

const ticketRefSchema = z.object({
  ticketId: z.number().int().positive(),
});

const chatInputSchema = z.object({
  ticketId: z.number().int().positive(),
  body: z.string().trim().min(1).max(env.MAX_MESSAGE_LENGTH),
  isInternalNote: z.boolean().optional(),
  attachments: z.array(z.string().min(1).max(2048)).max(10).optional(),
  clientMessageId: z.string().min(1).max(100).optional(),
});

const STAFF_ROLES = new Set(['SuperAdmin', 'CompanyAdmin', 'SupportAgent']);

function hasStaffRole(roles: string[]): boolean {
  return roles.some((role) => STAFF_ROLES.has(role));
}

function toPublicFromLaravelUser(user: LaravelUserResource): PublicIdentity {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatar: user.avatar ?? null,
    roles: user.roles ?? [],
  };
}

function toChatMessage(resource: LaravelMessageResource, clientMessageId?: string): ChatMessage {
  const message: ChatMessage = {
    id: resource.id,
    ticketId: resource.ticket_id,
    body: resource.body,
    isInternalNote: resource.is_internal_note,
    attachments: resource.attachments ?? null,
    user: resource.user === undefined || resource.user === null
      ? null
      : toPublicFromLaravelUser(resource.user),
    createdAt: resource.created_at ?? null,
    updatedAt: resource.updated_at ?? null,
  };

  if (clientMessageId !== undefined) {
    message.clientMessageId = clientMessageId;
  }

  return message;
}

async function publishTyping(
  publish: (envelope: RealtimeEnvelope) => Promise<void>,
  socket: TypedSocket,
  ticketId: number,
  isTyping: boolean,
): Promise<void> {
  const identity = socket.data.identity;

  const envelope: TypingEnvelope = {
    v: 1,
    event: 'ticket.typing',
    eventId: randomUUID(),
    companyId: identity.companyId,
    actorId: identity.userId,
    actorSocketId: socket.id,
    ticketId,
    occurredAt: new Date().toISOString(),
    origin: env.INSTANCE_ID,
    payload: {
      userId: identity.userId,
      userName: identity.name,
      isTyping,
    },
  };

  await publish(envelope);
}

async function handleTypingStart(
  socket: TypedSocket,
  deps: SocketHandlerDependencies,
  ticketId: number,
): Promise<void> {
  const state = socket.data.state;

  if (!state.authorizedTickets.has(ticketId)) {
    return;
  }

  const existingTimer = state.typingTimers.get(ticketId);

  if (existingTimer !== undefined) {
    clearTimeout(existingTimer);
  }

  const timer = setTimeout(() => {
    state.typingTimers.delete(ticketId);
    void publishTyping(deps.publish, socket, ticketId, false).catch((error: unknown) => {
      logger.warn({ err: error, ticketId }, 'Failed to publish typing stop');
    });
  }, env.TYPING_IDLE_TIMEOUT_MS);

  timer.unref();
  state.typingTimers.set(ticketId, timer);

  const now = Date.now();
  const lastSentAt = state.lastTypingSentAt.get(ticketId) ?? 0;

  if (now - lastSentAt >= env.TYPING_THROTTLE_MS) {
    state.lastTypingSentAt.set(ticketId, now);
    await publishTyping(deps.publish, socket, ticketId, true);
  }
}

async function handleTypingStop(
  socket: TypedSocket,
  deps: SocketHandlerDependencies,
  ticketId: number,
): Promise<void> {
  const state = socket.data.state;
  const timer = state.typingTimers.get(ticketId);

  if (timer === undefined) {
    return;
  }

  clearTimeout(timer);
  state.typingTimers.delete(ticketId);
  await publishTyping(deps.publish, socket, ticketId, false);
}

export function registerSocketHandlers(
  socket: TypedSocket,
  deps: SocketHandlerDependencies,
): void {
  const identity = socket.data.identity;

  socket.on('ticket:subscribe', (payload, ack) => {
    void respond(ack, { event: 'ticket:subscribe', socketId: socket.id, userId: identity.userId }, async () => {
      const { ticketId } = ticketRefSchema.parse(payload);
      const state = socket.data.state;
      const agentsRoom = hasStaffRole(identity.roles)
        ? ticketAgentsRoom(identity.companyId, ticketId)
        : null;

      if (!state.authorizedTickets.has(ticketId)) {
        if (state.authorizedTickets.size >= env.MAX_TICKET_SUBSCRIPTIONS) {
          throw new AppError('RATE_LIMITED', 'Too many ticket subscriptions on this connection.', 429);
        }

        await deps.ticketAccess.assertAccess(identity, ticketId);
        socket.join(ticketRoom(identity.companyId, ticketId));

        if (agentsRoom !== null) {
          socket.join(agentsRoom);
        }

        state.authorizedTickets.add(ticketId);
      }

      return {
        ticketId,
        room: ticketRoom(identity.companyId, ticketId),
        agentsRoom,
      };
    });
  });

  socket.on('ticket:unsubscribe', (payload, ack) => {
    void respond(ack, { event: 'ticket:unsubscribe', socketId: socket.id, userId: identity.userId }, async () => {
      const { ticketId } = ticketRefSchema.parse(payload);
      const state = socket.data.state;
      const room = ticketRoom(identity.companyId, ticketId);
      const agentsRoom = ticketAgentsRoom(identity.companyId, ticketId);

      socket.leave(room);
      socket.leave(agentsRoom);
      state.authorizedTickets.delete(ticketId);

      const timer = state.typingTimers.get(ticketId);

      if (timer !== undefined) {
        clearTimeout(timer);
        state.typingTimers.delete(ticketId);
      }

      state.lastTypingSentAt.delete(ticketId);

      return { ticketId };
    });
  });

  socket.on('chat:message', (payload, ack) => {
    void respond(ack, { event: 'chat:message', socketId: socket.id, userId: identity.userId }, async () => {
      const input = chatInputSchema.parse(payload);
      const state = socket.data.state;

      if (!state.chatBucket.tryConsume()) {
        throw new AppError('RATE_LIMITED', 'You are sending messages too quickly.', 429);
      }

      if (!state.authorizedTickets.has(input.ticketId)) {
        throw new AppError(
          'TICKET_NOT_SUBSCRIBED',
          'Subscribe to the ticket before sending messages.',
          403,
        );
      }

      const isInternalNote = input.isInternalNote === true;

      if (isInternalNote && !hasStaffRole(identity.roles)) {
        throw new AppError('FORBIDDEN', 'Only support staff can send internal notes.', 403);
      }

      const requestBody: Record<string, unknown> = {
        body: input.body,
        is_internal_note: isInternalNote,
      };

      if (input.attachments !== undefined) {
        requestBody.attachments = input.attachments;
      }

      const response = await laravelRequest<unknown>(`/tickets/${input.ticketId}/messages`, {
        method: 'POST',
        token: identity.token,
        body: requestBody,
      });

      const parsed = laravelMessageResponseSchema.safeParse(response);

      if (!parsed.success) {
        logger.error(
          { issues: parsed.error.issues, ticketId: input.ticketId },
          'Unexpected ticket message payload',
        );
        throw new AppError('UPSTREAM_ERROR', 'Unexpected message response from the API.', 502);
      }

      const message = toChatMessage(parsed.data.data, input.clientMessageId);

      const envelope: RealtimeEnvelope = {
        v: 1,
        event: 'chat.message',
        eventId: randomUUID(),
        companyId: identity.companyId,
        actorId: identity.userId,
        actorSocketId: socket.id,
        ticketId: input.ticketId,
        occurredAt: new Date().toISOString(),
        origin: env.INSTANCE_ID,
        payload: { message },
      };

      await deps.publish(envelope);

      return message;
    });
  });

  socket.on('typing:start', (payload) => {
    void (async () => {
      try {
        const { ticketId } = ticketRefSchema.parse(payload);
        await handleTypingStart(socket, deps, ticketId);
      } catch (error) {
        logger.warn({ err: error, socketId: socket.id }, 'Invalid typing:start payload');
      }
    })();
  });

  socket.on('typing:stop', (payload) => {
    void (async () => {
      try {
        const { ticketId } = ticketRefSchema.parse(payload);
        await handleTypingStop(socket, deps, ticketId);
      } catch (error) {
        logger.warn({ err: error, socketId: socket.id }, 'Invalid typing:stop payload');
      }
    })();
  });

  socket.on('presence:sync', (ack) => {
    void respond(ack, { event: 'presence:sync', socketId: socket.id, userId: identity.userId }, async () => {
      const onlineUserIds = await deps.presence.sync(identity.companyId);
      return { onlineUserIds };
    });
  });

  socket.on('presence:heartbeat', () => {
    void deps.presence.heartbeat(socket).catch((error: unknown) => {
      logger.warn({ err: error, socketId: socket.id }, 'Failed to process presence heartbeat');
    });
  });
}

export async function cleanupSocket(
  socket: TypedSocket,
  deps: SocketHandlerDependencies,
): Promise<void> {
  const state = socket.data.state;
  const typingTickets = [...state.typingTimers.keys()];

  for (const ticketId of typingTickets) {
    const timer = state.typingTimers.get(ticketId);

    if (timer !== undefined) {
      clearTimeout(timer);
    }

    state.typingTimers.delete(ticketId);

    try {
      await publishTyping(deps.publish, socket, ticketId, false);
    } catch (error) {
      logger.warn({ err: error, ticketId }, 'Failed to publish typing stop during cleanup');
    }
  }

  state.authorizedTickets.clear();
  state.lastTypingSentAt.clear();

  await deps.presence.unregister(socket);
}
