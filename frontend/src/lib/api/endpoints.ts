import { apiRequest } from "./client"
import type { AuthPayload, DashboardStats, Department, Paginated, Ticket, TicketFilters, TicketMessage, User } from "@/types"

interface ApiData<T> { data: T }

export async function login(payload: { email: string; password: string }): Promise<AuthPayload> {
  const res = await apiRequest<ApiData<AuthPayload>>("/auth/login", { method: "POST", body: payload })
  return res.data
}

export async function demoLogin(role: "super_admin" | "company_admin" | "agent" | "customer"): Promise<AuthPayload> {
  const res = await apiRequest<ApiData<AuthPayload>>("/auth/demo-login", { method: "POST", body: { role } })
  return res.data
}

export async function fetchMe(): Promise<User> {
  const res = await apiRequest<ApiData<User>>("/auth/me")
  return res.data
}

export async function logout(): Promise<void> {
  await apiRequest<{ message: string }>("/auth/logout", { method: "POST" })
}

function toQuery(filters: TicketFilters): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || value === null) continue
    params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ""
}

export async function listTickets(filters: TicketFilters): Promise<Paginated<Ticket>> {
  return apiRequest<Paginated<Ticket>>(`/tickets${toQuery(filters)}`)
}

export async function getTicket(id: number): Promise<Ticket> {
  const res = await apiRequest<ApiData<Ticket>>(`/tickets/${id}`)
  return res.data
}

export async function createTicket(payload: { subject: string; description: string; priority: string; department_id: number }): Promise<Ticket> {
  const res = await apiRequest<ApiData<Ticket>>("/tickets", { method: "POST", body: payload })
  return res.data
}

export async function updateTicket(id: number, payload: Partial<{ status: string; priority: string; assigned_agent_id: number | null }>): Promise<Ticket> {
  const res = await apiRequest<ApiData<Ticket>>(`/tickets/${id}`, { method: "PATCH", body: payload })
  return res.data
}

export async function createTicketMessage(ticketId: number, payload: { body: string; is_internal_note?: boolean }): Promise<TicketMessage> {
  const res = await apiRequest<ApiData<TicketMessage>>(`/tickets/${ticketId}/messages`, { method: "POST", body: payload })
  return res.data
}

export async function listDepartments(): Promise<Department[]> {
  const res = await apiRequest<ApiData<Department[]>>("/departments")
  return res.data
}

export async function listAgents(): Promise<User[]> {
  const res = await apiRequest<ApiData<User[]>>("/agents")
  return res.data
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const res = await apiRequest<ApiData<DashboardStats>>("/dashboard/stats")
  return res.data
}
