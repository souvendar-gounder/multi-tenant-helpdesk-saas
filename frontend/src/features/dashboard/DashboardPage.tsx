import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, BarChart3, Clock3, TicketCheck } from "lucide-react"
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell } from "recharts"
import { getDashboardStats, listTickets } from "@/lib/api/endpoints"
import { useAuth } from "@/app/auth"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDate, titleCase } from "@/lib/utils"

const PRIORITY_COLORS: Record<string, string> = {
  low: "#8aa0b2",
  medium: "#5a86ad",
  high: "#c28a43",
  critical: "#c86a6a",
}

export function DashboardPage() {
  const { user } = useAuth()
  const companyId = user?.company_id ?? "platform"

  const statsQuery = useQuery({
    queryKey: ["dashboard-stats", companyId],
    queryFn: getDashboardStats,
  })

  const recentTicketsQuery = useQuery({
    queryKey: ["tickets", companyId, "dashboard-recent"],
    queryFn: () => listTickets({ per_page: 8, page: 1 }),
  })

  const priorityData = useMemo(() => {
    const stats = statsQuery.data
    if (!stats) return []
    return Object.entries(stats.tickets_by_priority).map(([priority, count]) => ({ priority: titleCase(priority), raw: priority, count }))
  }, [statsQuery.data])

  const distributionData = useMemo(() => {
    const stats = statsQuery.data
    if (!stats) return []
    const breached = stats.sla_breached
    const open = Math.max(stats.open_tickets - breached, 0)
    const closed = Math.max(stats.total_tickets - stats.open_tickets, 0)
    return [
      { name: "Open (on track)", value: open, color: "#5a86ad" },
      { name: "Breached", value: breached, color: "#c86a6a" },
      { name: "Resolved/closed", value: closed, color: "#7aa58a" },
    ].filter((d) => d.value > 0)
  }, [statsQuery.data])

  const stats = statsQuery.data

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={<BarChart3 size={16} />} label="Total tickets" value={stats?.total_tickets} loading={statsQuery.isLoading} hint="All visible tenant tickets" />
        <KpiCard icon={<Clock3 size={16} />} label="Open tickets" value={stats?.open_tickets} loading={statsQuery.isLoading} hint="Open + in progress" />
        <KpiCard icon={<AlertTriangle size={16} />} label="SLA breached" value={stats?.sla_breached} loading={statsQuery.isLoading} hint="Past resolution due" tone="danger" />
        <KpiCard icon={<TicketCheck size={16} />} label="Resolution rate" value={stats ? `${stats.total_tickets === 0 ? 0 : Math.round(((stats.total_tickets - stats.open_tickets) / stats.total_tickets) * 100)}%` : undefined} loading={statsQuery.isLoading} hint="Resolved or closed share" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader>
            <CardTitle>Tickets by priority</CardTitle>
            <CardDescription>Current workload distribution across priority levels.</CardDescription>
          </CardHeader>
          <CardContent>
            {statsQuery.isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : statsQuery.isError ? (
              <ErrorState message={statsQuery.error instanceof Error ? statsQuery.error.message : "Failed to load stats."} onRetry={() => void statsQuery.refetch()} />
            ) : (
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={priorityData} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="priority" tickLine={false} axisLine={false} tick={{ fill: "var(--color-muted)", fontSize: 12 }} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--color-muted)", fontSize: 12 }} />
                    <Tooltip cursor={{ fill: "rgba(148,163,184,0.08)" }} contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-foreground)", fontSize: 12 }} />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {priorityData.map((entry) => <Cell key={entry.raw} fill={PRIORITY_COLORS[entry.raw] ?? "#5a86ad"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>SLA health</CardTitle>
            <CardDescription>Open, breached, and resolved ticket mix.</CardDescription>
          </CardHeader>
          <CardContent>
            {statsQuery.isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : statsQuery.isError ? (
              <ErrorState message={statsQuery.error instanceof Error ? statsQuery.error.message : "Failed to load stats."} onRetry={() => void statsQuery.refetch()} />
            ) : distributionData.length === 0 ? (
              <div className="flex h-[280px] items-center justify-center text-sm text-muted">No ticket data yet.</div>
            ) : (
              <div className="flex h-[280px] flex-col">
                <div className="min-h-0 flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={distributionData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="transparent">
                        {distributionData.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", background: "var(--color-surface)", color: "var(--color-foreground)", fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2 pt-2">
                  {distributionData.map((item) => (
                    <div key={item.name} className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-muted"><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />{item.name}</div>
                      <span className="font-medium text-foreground">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent tickets</CardTitle>
          <CardDescription>Latest tenant tickets requiring visibility.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {recentTicketsQuery.isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : recentTicketsQuery.isError ? (
            <div className="p-4"><ErrorState message={recentTicketsQuery.error instanceof Error ? recentTicketsQuery.error.message : "Failed to load tickets."} onRetry={() => void recentTicketsQuery.refetch()} /></div>
          ) : (recentTicketsQuery.data?.data.length ?? 0) === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted">No tickets yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-surface-muted text-[11px] uppercase tracking-[0.04em] text-muted">
                  <tr className="border-b border-border">
                    <th className="px-4 py-3 font-medium">Ticket</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium">Priority</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">SLA</th>
                    <th className="px-4 py-3 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {(recentTicketsQuery.data?.data ?? []).map((ticket) => (
                    <tr key={ticket.id} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-3">
                        <p className="font-medium text-foreground">{ticket.ticket_number}</p>
                        <p className="mt-0.5 max-w-[320px] truncate text-xs text-muted">{ticket.subject}</p>
                      </td>
                      <td className="px-4 py-3 text-foreground">{ticket.customer?.name ?? "—"}</td>
                      <td className="px-4 py-3"><Badge tone={ticket.priority === "critical" ? "red" : ticket.priority === "high" ? "amber" : ticket.priority === "medium" ? "blue" : "neutral"}>{titleCase(ticket.priority)}</Badge></td>
                      <td className="px-4 py-3"><Badge tone={ticket.status === "open" ? "blue" : ticket.status === "in_progress" ? "amber" : ticket.status === "resolved" ? "green" : "neutral"}>{titleCase(ticket.status)}</Badge></td>
                      <td className="px-4 py-3">{ticket.is_overdue ? <Badge tone="red">Breached</Badge> : <Badge tone="green">On track</Badge>}</td>
                      <td className="px-4 py-3 text-muted">{formatDate(ticket.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function KpiCard({ icon, label, value, loading, hint, tone = "default" }: { icon: React.ReactNode; label: string; value: number | string | undefined; loading: boolean; hint: string; tone?: "default" | "danger" }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted">{label}</p>
            {loading ? <Skeleton className="mt-3 h-8 w-20" /> : <p className={tone === "danger" ? "mt-2 text-2xl font-semibold tracking-[-0.02em] text-danger" : "mt-2 text-2xl font-semibold tracking-[-0.02em] text-foreground"}>{value ?? "—"}</p>}
            <p className="mt-1 text-xs text-muted">{hint}</p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface-muted text-muted">{icon}</div>
        </div>
      </CardContent>
    </Card>
  )
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-md border border-[#e6caca] bg-[#fbf3f3] px-4 py-4 dark:border-[#5a3535] dark:bg-[#2a1919]">
      <p className="text-sm font-medium text-[#9a4747] dark:text-[#e7a8a8]">Could not load analytics</p>
      <p className="mt-1 text-xs text-[#9a4747]/80 dark:text-[#e7a8a8]/80">{message}</p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>Retry</Button>
    </div>
  )
}
