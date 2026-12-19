import type { Server, Socket } from 'socket.io';
import type { AuthIdentity, PublicIdentity } from './auth';
import type { ChatMessage, PresenceUpdate } from './envelopes';

export interface TypingEvent {
  ticketId: number;
  userId: number;
  userName: string;
  isTyping: boolean;
}

export interface ConnectionReady {
  user: PublicIdentity;
  companyId: number;
  onlineUserIds: number[];
  heartbeatIntervalMs: number;
}

export type AckResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export type Ack<T> = (response: AckResponse<T>) => void;

export interface ChatMessageInput {
  ticketId: number;
  body: string;
  isInternalNote?: boolean;
  attachments?: string[];
  clientMessageId?: string;
}

export interface ServerToClientEvents {
  'connection:ready': (payload: ConnectionReady) => void;
  'chat:message': (payload: ChatMessage) => void;
  'ticket:typing': (payload: TypingEvent) => void;
  'presence:update': (payload: PresenceUpdate) => void;
  'presence:sync': (payload: { onlineUserIds: number[] }) => void;
  'server:error': (payload: { code: string; message: string }) => void;
}

export interface ClientToServerEvents {
  'ticket:subscribe': (
    payload: { ticketId: number },
    ack: Ack<{ ticketId: number; room: string; agentsRoom: string | null }>,
  ) => void;
  'ticket:unsubscribe': (payload: { ticketId: number }, ack: Ack<{ ticketId: number }>) => void;
  'chat:message': (payload: ChatMessageInput, ack: Ack<ChatMessage>) => void;
  'typing:start': (payload: { ticketId: number }) => void;
  'typing:stop': (payload: { ticketId: number }) => void;
  'presence:sync': (ack: Ack<{ onlineUserIds: number[] }>) => void;
  'presence:heartbeat': () => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketRuntimeState {
  authorizedTickets: Set<number>;
  chatBucket: { tryConsume(cost?: number): boolean };
  typingTimers: Map<number, NodeJS.Timeout>;
  lastTypingSentAt: Map<number, number>;
}

export interface SocketData {
  identity: AuthIdentity;
  state: SocketRuntimeState;
}

export type TypedServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
