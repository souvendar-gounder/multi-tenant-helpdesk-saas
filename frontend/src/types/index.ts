export type Role = "SuperAdmin" | "CompanyAdmin" | "SupportAgent" | "Customer"

export interface Company {
  id: number
  name: string
  slug?: string
  plan?: "free" | "pro" | "enterprise"
}

export interface User {
  id: number
  name: string
  email: string
  avatar: string | null
  is_online: boolean
  company_id: number | null
  roles: Role[]
  company?: Company | null
  created_at?: string
}

export interface Department {
  id: number
  name: string
  description: string | null
  tickets_count?: number
  created_at?: string
}

export type TicketStatus = "open" | "in_progress" | "resolved" | "closed"
export type TicketPriority = "low" | "medium" | "high" | "critical"
export type Sentiment = "positive" | "neutral" | "frustrated" | "urgent"

export interface TicketMessage {
  id: number
  ticket_id: number
  body: string
  is_internal_note: boolean
  attachments: string[] | null
  user: Pick<User, "id" | "name" | "email" | "avatar"> | null
  created_at: string | null
  updated_at?: string | null
  clientMessageId?: string
  pending?: boolean
}

export interface Ticket {
  id: number
  ticket_number: string
  subject: string
  status: TicketStatus
  priority: TicketPriority
  ai_summary: string | null
  ai_sentiment: Sentiment | null
  first_response_due_at: string | null
  resolution_due_at: string | null
  resolved_at: string | null
  is_overdue: boolean
  department?: Department
  customer?: Pick<User, "id" | "name" | "email" | "avatar">
  assigned_agent?: Pick<User, "id" | "name" | "email" | "avatar"> | null
  messages?: TicketMessage[]
  created_at: string | null
  updated_at: string | null
}

export interface Paginated<T> {
  data: T[]
  links?: { first: string | null; last: string | null; prev: string | null; next: string | null }
  meta: { current_page: number; from: number | null; last_page: number; per_page: number; to: number | null; total: number }
}

export interface AuthPayload {
  token: string
  token_type: string
  user: User
}

export interface DashboardStats {
  total_tickets: number
  open_tickets: number
  sla_breached: number
  tickets_by_priority: Record<string, number>
}

export interface TicketFilters {
  status?: string
  priority?: string
  assigned_agent_id?: string
  search?: string
  page?: number
  per_page?: number
}
