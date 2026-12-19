import { io, type Socket } from "socket.io-client"
import type { TicketMessage, User } from "@/types"

const REALTIME_URL = (import.meta.env.VITE_REALTIME_URL as string | undefined)?.replace(/\/$/, "") ?? "http://localhost:4000"

export interface TypingEvent {
  ticketId: number
  userId: number
  userName: string
  isTyping: boolean
}

export interface PresenceUpdate {
  userId: number
  status: "online" | "offline"
  connections: number
  updatedAt: string
}

export interface ConnectionReady {
  user: Pick<User, "id" | "name" | "email" | "avatar" | "roles">
  companyId: number
  onlineUserIds: number[]
  heartbeatIntervalMs: number
}

interface ServerToClientEvents {
  "connection:ready": (payload: ConnectionReady) => void
  "chat:message": (payload: TicketMessage) => void
  "ticket:typing": (payload: TypingEvent) => void
  "presence:update": (payload: PresenceUpdate) => void
  "presence:sync": (payload: { onlineUserIds: number[] }) => void
  "server:error": (payload: { code: string; message: string }) => void
}

type Ack<T> = (response: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }) => void

interface ClientToServerEvents {
  "ticket:subscribe": (payload: { ticketId: number }, ack: Ack<{ ticketId: number }>) => void
  "ticket:unsubscribe": (payload: { ticketId: number }, ack: Ack<{ ticketId: number }>) => void
  "chat:message": (payload: { ticketId: number; body: string; isInternalNote?: boolean; clientMessageId?: string }, ack: Ack<TicketMessage>) => void
  "typing:start": (payload: { ticketId: number }) => void
  "typing:stop": (payload: { ticketId: number }) => void
  "presence:sync": (ack: Ack<{ onlineUserIds: number[] }>) => void
  "presence:heartbeat": () => void
}

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>

export function createRealtimeSocket(token: string): AppSocket {
  return io(REALTIME_URL, {
    path: "/socket.io",
    transports: ["websocket", "polling"],
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
    timeout: 10000,
    auth: { token },
  })
}
