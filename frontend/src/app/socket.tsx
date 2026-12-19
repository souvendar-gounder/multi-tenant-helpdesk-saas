import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { Ticket, TicketMessage } from "@/types"
import { createRealtimeSocket, type AppSocket, type ConnectionReady, type PresenceUpdate, type TypingEvent } from "@/lib/socket/client"
import { useAuth } from "./auth"

interface SocketContextValue {
  socket: AppSocket | null
  connected: boolean
  onlineUserIds: Set<number>
  typingByTicket: Record<number, { userId: number; userName: string; at: number }[]>
  subscribeTicket: (ticketId: number) => void
  unsubscribeTicket: (ticketId: number) => void
  sendTypingStart: (ticketId: number) => void
  sendTypingStop: (ticketId: number) => void
}

const SocketContext = createContext<SocketContextValue | null>(null)

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth()
  const queryClient = useQueryClient()
  const [socket, setSocket] = useState<AppSocket | null>(null)
  const [connected, setConnected] = useState(false)
  const [onlineUserIds, setOnlineUserIds] = useState<Set<number>>(new Set())
  const [typingByTicket, setTypingByTicket] = useState<Record<number, { userId: number; userName: string; at: number }[]>>({})
  const heartbeatRef = useRef<number | null>(null)
  const activeTicketRef = useRef<number | null>(null)

  useEffect(() => {
    if (!token || !user) {
      setSocket(null)
      setConnected(false)
      setOnlineUserIds(new Set())
      setTypingByTicket({})
      return
    }

    const s = createRealtimeSocket(token)
    setSocket(s)

    const clearHeartbeat = () => {
      if (heartbeatRef.current !== null) {
        window.clearInterval(heartbeatRef.current)
        heartbeatRef.current = null
      }
    }

    const onReady = (payload: ConnectionReady) => {
      setConnected(true)
      setOnlineUserIds(new Set(payload.onlineUserIds))
      clearHeartbeat()
      heartbeatRef.current = window.setInterval(() => {
        s.emit("presence:heartbeat")
      }, payload.heartbeatIntervalMs)
      if (activeTicketRef.current) {
        s.emit("ticket:subscribe", { ticketId: activeTicketRef.current }, () => undefined)
      }
    }

    const onDisconnect = () => {
      setConnected(false)
      clearHeartbeat()
    }

    const onPresence = (payload: PresenceUpdate) => {
      setOnlineUserIds((prev) => {
        const next = new Set(prev)
        if (payload.status === "online") next.add(payload.userId)
        else next.delete(payload.userId)
        return next
      })
    }

    const onTyping = (payload: TypingEvent) => {
      setTypingByTicket((prev) => {
        const list = prev[payload.ticketId] ?? []
        const without = list.filter((t) => t.userId !== payload.userId)
        const nextList = payload.isTyping ? [...without, { userId: payload.userId, userName: payload.userName, at: Date.now() }] : without
        return { ...prev, [payload.ticketId]: nextList }
      })
      if (payload.isTyping) {
        window.setTimeout(() => {
          setTypingByTicket((prev) => {
            const list = prev[payload.ticketId] ?? []
            const nextList = list.filter((t) => !(t.userId === payload.userId && Date.now() - t.at >= 4500))
            return { ...prev, [payload.ticketId]: nextList }
          })
        }, 5000)
      }
    }

    const onChatMessage = (message: TicketMessage) => {
      queryClient.setQueryData<Ticket | undefined>(["ticket", user.company_id, message.ticket_id], (existing) => {
        if (!existing) return existing
        const messages = existing.messages ?? []
        const exists = messages.some((m) => m.id === message.id || (message.clientMessageId && m.clientMessageId === message.clientMessageId))
        if (exists) {
          return {
            ...existing,
            messages: messages.map((m) => (m.id === message.id || (message.clientMessageId && m.clientMessageId === message.clientMessageId) ? { ...message, pending: false } : m)),
          }
        }
        return { ...existing, messages: [...messages, message] }
      })
      void queryClient.invalidateQueries({ queryKey: ["tickets"] })
    }

    s.on("connection:ready", onReady)
    s.on("disconnect", onDisconnect)
    s.on("presence:update", onPresence)
    s.on("ticket:typing", onTyping)
    s.on("chat:message", onChatMessage)
    s.io.on("reconnect", () => {
      if (activeTicketRef.current) {
        s.emit("ticket:subscribe", { ticketId: activeTicketRef.current }, () => undefined)
      }
      void queryClient.invalidateQueries({ queryKey: ["tickets"] })
      if (activeTicketRef.current) void queryClient.invalidateQueries({ queryKey: ["ticket", user.company_id, activeTicketRef.current] })
    })

    s.connect()

    return () => {
      clearHeartbeat()
      s.removeAllListeners()
      s.io.removeAllListeners()
      s.disconnect()
    }
  }, [token, user, queryClient])

  const value = useMemo<SocketContextValue>(() => ({
    socket,
    connected,
    onlineUserIds,
    typingByTicket,
    subscribeTicket: (ticketId: number) => {
      activeTicketRef.current = ticketId
      socket?.emit("ticket:subscribe", { ticketId }, () => undefined)
    },
    unsubscribeTicket: (ticketId: number) => {
      if (activeTicketRef.current === ticketId) activeTicketRef.current = null
      socket?.emit("ticket:unsubscribe", { ticketId }, () => undefined)
    },
    sendTypingStart: (ticketId: number) => socket?.emit("typing:start", { ticketId }),
    sendTypingStop: (ticketId: number) => socket?.emit("typing:stop", { ticketId }),
  }), [socket, connected, onlineUserIds, typingByTicket])

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
}

export function useSocket(): SocketContextValue {
  const ctx = useContext(SocketContext)
  if (!ctx) throw new Error("useSocket must be used within SocketProvider")
  return ctx
}
