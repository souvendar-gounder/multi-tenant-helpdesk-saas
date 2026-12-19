import { Badge } from "@/components/ui/badge"
import type { Sentiment, TicketPriority, TicketStatus } from "@/types"
import { titleCase } from "@/lib/utils"

export function StatusBadge({ status }: { status: TicketStatus }) {
  const tone = status === "open" ? "blue" : status === "in_progress" ? "amber" : status === "resolved" ? "green" : "neutral"
  return <Badge tone={tone}>{titleCase(status)}</Badge>
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  const tone = priority === "critical" ? "red" : priority === "high" ? "amber" : priority === "medium" ? "blue" : "neutral"
  return <Badge tone={tone}>{titleCase(priority)}</Badge>
}

export function SentimentBadge({ sentiment }: { sentiment: Sentiment | null }) {
  if (!sentiment) return <Badge tone="neutral">No sentiment</Badge>
  const tone = sentiment === "urgent" ? "red" : sentiment === "frustrated" ? "amber" : sentiment === "positive" ? "green" : "neutral"
  return <Badge tone={tone}>{titleCase(sentiment)}</Badge>
}

export function SlaBadge({ isOverdue, dueAt }: { isOverdue: boolean; dueAt: string | null }) {
  if (isOverdue) return <Badge tone="red">SLA breached</Badge>
  if (!dueAt) return <Badge tone="neutral">No SLA</Badge>
  const ms = new Date(dueAt).getTime() - Date.now()
  if (Number.isNaN(ms)) return <Badge tone="neutral">No SLA</Badge>
  if (ms < 60 * 60 * 1000) return <Badge tone="amber">Due soon</Badge>
  return <Badge tone="green">On track</Badge>
}
