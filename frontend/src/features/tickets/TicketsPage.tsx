import { useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { AlertCircle, Clock3, Filter, MessageSquare, RefreshCw, Send, UserRound } from "lucide-react"
import { useAuth } from "@/app/auth"
import { useSocket } from "@/app/socket"
import { useToast } from "@/components/ui/toast"
import { listAgents, listDepartments, listTickets, getTicket, createTicketMessage, updateTicket } from "@/lib/api/endpoints"
import type { Ticket, TicketFilters, TicketMessage } from "@/types"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Avatar } from "@/components/ui/avatar"
import { Textarea } from "@/components/ui/textarea"
import { cn, formatDate, formatRelative, titleCase } from "@/lib/utils"
import { PriorityBadge, SentimentBadge, SlaBadge, StatusBadge } from "./ticket-ui"

function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay)
    return () => window.clearTimeout(id)
  }, [value, delay])
  return debounced
}

export function TicketsPage() {
  const { user, hasRole } = useAuth()
  const { connected, onlineUserIds, typingByTicket, subscribeTicket, unsubscribeTicket, sendTypingStart, sendTypingStop } = useSocket()
  const { notify } = useToast()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const params = useParams<{ ticketId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const isStaff = hasRole("SuperAdmin", "CompanyAdmin", "SupportAgent")
  const companyId = user?.company_id ?? "platform"
  const selectedTicketId = params.ticketId ? Number(params.ticketId) : null

  const [searchInput, setSearchInput] = useState(searchParams.get("search") ?? "")
  const debouncedSearch = useDebouncedValue(searchInput, 350)

  const filters: TicketFilters = {
    status: searchParams.get("status") ?? "",
    priority: searchParams.get("priority") ?? "",
    search: debouncedSearch || "",
    page: Number(searchParams.get("page") ?? "1") || 1,
    per_page: 15,
  }

  useEffect(() => {
    const next = new URLSearchParams(searchParams)
    if (debouncedSearch) next.set("search", debouncedSearch)
    else next.delete("search")
    next.set("page", "1")
    setSearchParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch])

  const ticketsQuery = useQuery({
    queryKey: ["tickets", companyId, filters.status, filters.priority, filters.search, filters.page],
    queryFn: () => listTickets(filters),
  })

  useQuery({
    queryKey: ["departments", companyId],
    queryFn: listDepartments,
    enabled: isStaff,
  })

  const agentsQuery = useQuery({
    queryKey: ["agents", companyId],
    queryFn: listAgents,
    enabled: isStaff,
  })

  useEffect(() => {
    if (!selectedTicketId && ticketsQuery.data?.data?.[0]) {
      navigate(`/app/tickets/${ticketsQuery.data.data[0].id}?${searchParams.toString()}`, { replace: true })
    }
  }, [selectedTicketId, ticketsQuery.data, navigate, searchParams])

  useEffect(() => {
    if (!selectedTicketId) return
    subscribeTicket(selectedTicketId)
    return () => unsubscribeTicket(selectedTicketId)
  }, [selectedTicketId, subscribeTicket, unsubscribeTicket])

  const ticketQuery = useQuery({
    queryKey: ["ticket", companyId, selectedTicketId],
    queryFn: () => getTicket(selectedTicketId as number),
    enabled: selectedTicketId !== null,
  })

  const updateMutation = useMutation({
    mutationFn: (payload: { id: number; data: Partial<{ status: string; priority: string; assigned_agent_id: number | null }> }) =>
      updateTicket(payload.id, payload.data),
    onSuccess: (updated) => {
      queryClient.setQueryData(["ticket", companyId, updated.id], (old: Ticket | undefined) => (old ? { ...old, ...updated, messages: old.messages } : updated))
      void queryClient.invalidateQueries({ queryKey: ["tickets"] })
      notify({ title: "Ticket updated", tone: "success" })
    },
    onError: (error) => notify({ title: "Update failed", description: error instanceof Error ? error.message : "Could not update ticket.", tone: "error" }),
  })

  const [draft, setDraft] = useState("")
  const [internalNote, setInternalNote] = useState(false)
  const [composerError, setComposerError] = useState<string | null>(null)
  const typingTimer = useRef<number | null>(null)

  useEffect(() => {
    setDraft("")
    setInternalNote(false)
    setComposerError(null)
  }, [selectedTicketId])

  const messageMutation = useMutation({
    mutationFn: async (payload: { ticketId: number; body: string; is_internal_note: boolean; clientMessageId: string }) => {
      return createTicketMessage(payload.ticketId, { body: payload.body, is_internal_note: payload.is_internal_note })
    },
    onMutate: async (payload) => {
      setComposerError(null)
      await queryClient.cancelQueries({ queryKey: ["ticket", companyId, payload.ticketId] })
      const previous = queryClient.getQueryData<Ticket>(["ticket", companyId, payload.ticketId])
      const optimistic: TicketMessage = {
        id: -Date.now(),
        ticket_id: payload.ticketId,
        body: payload.body,
        is_internal_note: payload.is_internal_note,
        attachments: null,
        user: user ? { id: user.id, name: user.name, email: user.email, avatar: user.avatar } : null,
        created_at: new Date().toISOString(),
        clientMessageId: payload.clientMessageId,
        pending: true,
      }
      if (previous) {
        queryClient.setQueryData<Ticket>(["ticket", companyId, payload.ticketId], {
          ...previous,
          messages: [...(previous.messages ?? []), optimistic],
        })
      }
      setDraft("")
      return { previous }
    },
    onError: (error, payload, context) => {
      if (context?.previous) queryClient.setQueryData(["ticket", companyId, payload.ticketId], context.previous)
      setComposerError(error instanceof Error ? error.message : "Could not send message.")
    },
    onSuccess: (message, payload) => {
      queryClient.setQueryData<Ticket | undefined>(["ticket", companyId, payload.ticketId], (existing) => {
        if (!existing) return existing
        const messages = existing.messages ?? []
        const withoutOptimistic = messages.filter((m) => m.clientMessageId !== payload.clientMessageId && m.id !== message.id)
        return { ...existing, messages: [...withoutOptimistic, { ...message, clientMessageId: payload.clientMessageId, pending: false }] }
      })
      void queryClient.invalidateQueries({ queryKey: ["tickets"] })
    },
  })

  const selectedTicket = ticketQuery.data ?? ticketsQuery.data?.data.find((t) => t.id === selectedTicketId) ?? null
  const typingUsers = (selectedTicketId ? typingByTicket[selectedTicketId] ?? [] : []).filter((t) => t.userId !== user?.id)

  const onDraftChange = (value: string) => {
    setDraft(value)
    if (!selectedTicketId) return
    sendTypingStart(selectedTicketId)
    if (typingTimer.current) window.clearTimeout(typingTimer.current)
    typingTimer.current = window.setTimeout(() => {
      sendTypingStop(selectedTicketId)
    }, 1200)
  }

  const submitMessage = async () => {
    if (!selectedTicketId) return
    const body = draft.trim()
    if (!body) return
    if (typingTimer.current) window.clearTimeout(typingTimer.current)
    sendTypingStop(selectedTicketId)
    await messageMutation.mutateAsync({
      ticketId: selectedTicketId,
      body,
      is_internal_note: isStaff ? internalNote : false,
      clientMessageId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    })
  }

  const setFilter = (key: "status" | "priority", value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    next.set("page", "1")
    setSearchParams(next)
  }

  const tickets = ticketsQuery.data?.data ?? []
  const stats = useMemo(() => {
    const open = tickets.filter((t) => ["open", "in_progress"].includes(t.status)).length
    const breached = tickets.filter((t) => t.is_overdue).length
    return { open, breached }
  }, [tickets])

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <MetricCard label="Visible tickets" value={ticketsQuery.data?.meta.total ?? tickets.length} hint={isStaff ? "Tenant queue scope" : "Your requests"} />
        <MetricCard label="Open / in progress" value={stats.open} hint="Needs attention" />
        <MetricCard label="SLA breached" value={stats.breached} hint="Past resolution due" tone={stats.breached > 0 ? "danger" : "default"} />
      </div>

      <div className="grid min-h-[calc(100vh-220px)] gap-4 xl:grid-cols-[340px_minmax(0,1fr)_320px]">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Ticket queue</CardTitle>
                <CardDescription>{isStaff ? "Prioritize by status, urgency, and SLA risk." : "Track your support requests."}</CardDescription>
              </div>
              <Button variant="ghost" size="icon" aria-label="Refresh tickets" onClick={() => void queryClient.invalidateQueries({ queryKey: ["tickets"] })}>
                <RefreshCw size={15} />
              </Button>
            </div>
            <div className="space-y-2">
              <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search subject, number, customer..." />
              <div className="grid grid-cols-2 gap-2">
                <Select value={filters.status ?? ""} onChange={(e) => setFilter("status", e.target.value)}>
                  <option value="">All statuses</option>
                  <option value="open">Open</option>
                  <option value="in_progress">In progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </Select>
                <Select value={filters.priority ?? ""} onChange={(e) => setFilter("priority", e.target.value)}>
                  <option value="">All priorities</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {ticketsQuery.isLoading ? (
              <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
            ) : ticketsQuery.isError ? (
              <StateMessage icon={<AlertCircle size={16} />} title="Could not load tickets" body={ticketsQuery.error instanceof Error ? ticketsQuery.error.message : "Please try again."} action={<Button variant="secondary" size="sm" onClick={() => void ticketsQuery.refetch()}>Retry</Button>} />
            ) : tickets.length === 0 ? (
              <StateMessage icon={<Filter size={16} />} title="No tickets found" body="Try adjusting filters or search terms." />
            ) : (
              <div className="max-h-[70vh] overflow-auto">
                {tickets.map((ticket) => {
                  const active = ticket.id === selectedTicketId
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => navigate(`/app/tickets/${ticket.id}?${searchParams.toString()}`)}
                      className={cn("w-full border-b border-border px-4 py-3 text-left transition-colors hover:bg-surface-muted", active && "bg-surface-muted")}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] text-muted">{ticket.ticket_number} · {ticket.department?.name ?? "General"}</p>
                          <p className="mt-1 line-clamp-2 text-sm font-medium text-foreground">{ticket.subject}</p>
                        </div>
                        {ticket.is_overdue ? <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-danger" /> : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={ticket.status} />
                        <PriorityBadge priority={ticket.priority} />
                        <SlaBadge isOverdue={ticket.is_overdue} dueAt={ticket.resolution_due_at} />
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted">
                        <span className="truncate">{ticket.customer?.name ?? "Customer"}</span>
                        <span>{formatRelative(ticket.resolution_due_at)}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="border-b border-border">
            {selectedTicket ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs text-muted">{selectedTicket.ticket_number}</p>
                      <StatusBadge status={selectedTicket.status} />
                      <PriorityBadge priority={selectedTicket.priority} />
                      <SlaBadge isOverdue={selectedTicket.is_overdue} dueAt={selectedTicket.resolution_due_at} />
                    </div>
                    <CardTitle className="mt-2 text-base">{selectedTicket.subject}</CardTitle>
                    <CardDescription>
                      Created {formatDate(selectedTicket.created_at)} {selectedTicket.department ? `· ${selectedTicket.department.name}` : ""}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted">
                    <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-1", connected ? "border-border bg-surface-muted" : "border-[#ead7b8] bg-[#fbf6ee] text-[#8a5a24] dark:border-[#5a4628] dark:bg-[#2a2115] dark:text-[#e6c58f]")}>
                      <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-success" : "bg-warning")} />
                      {connected ? "Live" : "Offline"}
                    </span>
                  </div>
                </div>

                {isStaff ? (
                  <div className="grid gap-2 sm:grid-cols-3">
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Status</span>
                      <Select
                        value={selectedTicket.status}
                        disabled={updateMutation.isPending}
                        onChange={(e) => updateMutation.mutate({ id: selectedTicket.id, data: { status: e.target.value } })}
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In progress</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                      </Select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Priority</span>
                      <Select
                        value={selectedTicket.priority}
                        disabled={updateMutation.isPending}
                        onChange={(e) => updateMutation.mutate({ id: selectedTicket.id, data: { priority: e.target.value } })}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </Select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-muted">Assignee</span>
                      <Select
                        value={selectedTicket.assigned_agent?.id ? String(selectedTicket.assigned_agent.id) : ""}
                        disabled={updateMutation.isPending || agentsQuery.isLoading}
                        onChange={(e) => updateMutation.mutate({ id: selectedTicket.id, data: { assigned_agent_id: e.target.value ? Number(e.target.value) : null } })}
                      >
                        <option value="">Unassigned</option>
                        {(agentsQuery.data ?? []).map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
                      </Select>
                    </label>
                  </div>
                ) : null}
              </div>
            ) : (
              <div>
                <CardTitle>Conversation</CardTitle>
                <CardDescription>Select a ticket to view details and messages.</CardDescription>
              </div>
            )}
          </CardHeader>

          <CardContent className="flex min-h-[520px] flex-col p-0">
            {ticketQuery.isLoading && selectedTicketId ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-16 w-3/4" />
                <Skeleton className="h-16 w-2/3 self-end" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : ticketQuery.isError ? (
              <StateMessage icon={<AlertCircle size={16} />} title="Could not load ticket" body={ticketQuery.error instanceof Error ? ticketQuery.error.message : "Please try again."} action={<Button variant="secondary" size="sm" onClick={() => void ticketQuery.refetch()}>Retry</Button>} />
            ) : !selectedTicket ? (
              <StateMessage icon={<MessageSquare size={16} />} title="No ticket selected" body="Choose a ticket from the queue to see AI triage, SLA timing, and conversation history." />
            ) : (
              <>
                <div className="grid gap-3 border-b border-border bg-surface-muted/50 p-4 md:grid-cols-2">
                  <div className="rounded-md border border-border bg-surface p-3">
                    <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted">AI triage</p>
                    <p className="mt-2 text-sm leading-6 text-foreground">{selectedTicket.ai_summary || "No AI summary yet. New tickets are triaged automatically."}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <SentimentBadge sentiment={selectedTicket.ai_sentiment} />
                      <PriorityBadge priority={selectedTicket.priority} />
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-surface p-3">
                    <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted">SLA timing</p>
                    <div className="mt-2 space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-3"><span className="text-muted">First response due</span><span className="text-foreground">{formatDate(selectedTicket.first_response_due_at)}</span></div>
                      <div className="flex items-center justify-between gap-3"><span className="text-muted">Resolution due</span><span className="text-foreground">{formatDate(selectedTicket.resolution_due_at)}</span></div>
                      <div className="flex items-center justify-between gap-3"><span className="text-muted">Resolution status</span><span className="text-foreground">{formatRelative(selectedTicket.resolution_due_at)}</span></div>
                    </div>
                    <div className="mt-3"><SlaBadge isOverdue={selectedTicket.is_overdue} dueAt={selectedTicket.resolution_due_at} /></div>
                  </div>
                </div>

                <div className="flex-1 space-y-3 overflow-auto p-4">
                  {(selectedTicket.messages ?? []).length === 0 ? (
                    <div className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted">No messages yet.</div>
                  ) : (
                    (selectedTicket.messages ?? []).map((message) => {
                      const mine = message.user?.id === user?.id
                      return (
                        <div key={`${message.id}-${message.clientMessageId ?? ""}`} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                          <div className={cn("max-w-[85%] rounded-lg border px-3 py-2.5", message.is_internal_note ? "border-[#ead7b8] bg-[#fbf8f2] dark:border-[#5a4628] dark:bg-[#241e16]" : mine ? "border-[#c9dceb] bg-[#f3f8fc] dark:border-[#34516a] dark:bg-[#162330]" : "border-border bg-surface")}>
                            <div className="mb-1 flex flex-wrap items-center gap-2">
                              <span className="text-xs font-medium text-foreground">{message.user?.name ?? "System"}</span>
                              <span className="text-[11px] text-muted">{formatDate(message.created_at)}</span>
                              {message.is_internal_note ? <Badge tone="amber">Internal note</Badge> : null}
                              {message.pending ? <span className="text-[11px] text-muted">Sending...</span> : null}
                            </div>
                            <p className="whitespace-pre-wrap text-sm leading-6 text-foreground">{message.body}</p>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                <div className="border-t border-border p-4">
                  {typingUsers.length > 0 ? (
                    <p className="mb-2 text-[11px] text-muted">{typingUsers.map((t) => t.userName).join(", ")} typing...</p>
                  ) : null}
                  {composerError ? <p className="mb-2 text-xs text-danger">{composerError}</p> : null}
                  <Textarea
                    value={draft}
                    onChange={(e) => onDraftChange(e.target.value)}
                    placeholder={isStaff ? "Write a reply or internal note..." : "Write a reply..."}
                    className="min-h-[110px]"
                  />
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {isStaff ? (
                        <label className="inline-flex items-center gap-2 text-xs text-muted">
                          <input type="checkbox" checked={internalNote} onChange={(e) => setInternalNote(e.target.checked)} className="rounded border-border" />
                          Internal note
                        </label>
                      ) : <span className="text-[11px] text-muted">Replies are visible to your support team.</span>}
                    </div>
                    <Button onClick={() => void submitMessage()} disabled={messageMutation.isPending || draft.trim().length === 0 || !connected && false}>
                      <Send size={14} />
                      {messageMutation.isPending ? "Sending..." : "Send message"}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Context</CardTitle>
            <CardDescription>Customer, ownership, and SLA details.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!selectedTicket ? (
              <p className="text-sm text-muted">Select a ticket to view context.</p>
            ) : (
              <>
                <div className="rounded-md border border-border bg-surface-muted p-3">
                  <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted">Customer</p>
                  <div className="mt-3 flex items-center gap-3">
                    <Avatar name={selectedTicket.customer?.name ?? "Customer"} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{selectedTicket.customer?.name ?? "Unknown customer"}</p>
                      <p className="truncate text-[11px] text-muted">{selectedTicket.customer?.email ?? "No email"}</p>
                    </div>
                  </div>
                  {selectedTicket.customer?.id ? (
                    <div className="mt-3 text-[11px] text-muted">
                      Presence: {onlineUserIds.has(selectedTicket.customer.id) ? <span className="text-success">Online</span> : <span>Offline</span>}
                    </div>
                  ) : null}
                </div>

                <div className="space-y-3">
                  <DetailRow label="Assignee" value={selectedTicket.assigned_agent?.name ?? "Unassigned"} />
                  <DetailRow label="Department" value={selectedTicket.department?.name ?? "—"} />
                  <DetailRow label="Status" value={titleCase(selectedTicket.status)} />
                  <DetailRow label="Priority" value={titleCase(selectedTicket.priority)} />
                  <DetailRow label="Sentiment" value={selectedTicket.ai_sentiment ? titleCase(selectedTicket.ai_sentiment) : "Not detected"} />
                  <DetailRow label="Created" value={formatDate(selectedTicket.created_at)} />
                  <DetailRow label="Last updated" value={formatDate(selectedTicket.updated_at)} />
                  <DetailRow label="Resolved" value={formatDate(selectedTicket.resolved_at)} />
                </div>

                <div className="rounded-md border border-border p-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground"><Clock3 size={14} className="text-muted" />SLA</div>
                  <div className="mt-3 space-y-2 text-[12px]">
                    <div className="flex justify-between gap-3"><span className="text-muted">First response</span><span className={cn(new Date(selectedTicket.first_response_due_at ?? 0).getTime() < Date.now() && !["resolved","closed"].includes(selectedTicket.status) ? "text-danger" : "text-foreground")}>{formatRelative(selectedTicket.first_response_due_at)}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-muted">Resolution</span><span className={cn(selectedTicket.is_overdue ? "text-danger" : "text-foreground")}>{formatRelative(selectedTicket.resolution_due_at)}</span></div>
                  </div>
                </div>

                <div className="rounded-md border border-border p-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground"><UserRound size={14} className="text-muted" />Agent presence</div>
                  <div className="mt-3 space-y-2">
                    {(agentsQuery.data ?? []).slice(0, 5).map((agent) => (
                      <div key={agent.id} className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="truncate text-foreground">{agent.name}</span>
                        <span className={cn("text-[11px]", onlineUserIds.has(agent.id) ? "text-success" : "text-muted")}>{onlineUserIds.has(agent.id) ? "Online" : "Offline"}</span>
                      </div>
                    ))}
                    {!isStaff ? <p className="text-[11px] text-muted">Agent presence is visible in real time.</p> : null}
                    {isStaff && (agentsQuery.data ?? []).length === 0 ? <p className="text-[11px] text-muted">No agents found.</p> : null}
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function MetricCard({ label, value, hint, tone = "default" }: { label: string; value: number; hint: string; tone?: "default" | "danger" }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted">{label}</p>
        <p className={cn("mt-2 text-2xl font-semibold tracking-[-0.02em]", tone === "danger" ? "text-danger" : "text-foreground")}>{value}</p>
        <p className="mt-1 text-xs text-muted">{hint}</p>
      </CardContent>
    </Card>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border pb-2 last:border-b-0 last:pb-0">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="text-right text-[12px] text-foreground">{value}</span>
    </div>
  )
}

function StateMessage({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface-muted text-muted">{icon}</div>
      <p className="mt-3 text-sm font-medium text-foreground">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-5 text-muted">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
