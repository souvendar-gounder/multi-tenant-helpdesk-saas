# Project Handover & Build Context — Multi-Tenant B2B Helpdesk & AI SLA Ticketing SaaS

## 1. Developer Profile & Goal
- **Experience:** 4+ years in PHP, with working experience in Laravel and MERN stack.
- **Goal:** Build a production-grade, full-stack portfolio project using free AI tooling (**OpenCode** + **Big Pickle** / **Gemini 3.8 Flash**) to land a high-paying Mid-to-Senior Full-Stack Engineer role.

## 2. Monorepo Structure & Tech Stack
- **Root:** `AGENTS.md` (strict coding rules: PHP 8.3+, Laravel 13, Service-Repository pattern, FormRequests, API Resources, eager-loading to prevent N+1, strict TypeScript).
- **`/backend`:** Laravel 13 (`^13.17`) API-only + Sanctum + Spatie `laravel-permission` + MySQL + Redis.
- **`/frontend`:** React + Vite + TypeScript + Tailwind CSS + Shadcn/UI + TanStack Query.
- **`/realtime-service`:** Node.js + Express + Socket.io + Redis Pub/Sub microservice (to showcase MERN/Node real-time architecture alongside PHP).

## 3. Completed Work (Day 1 – Day 3 — DONE)
- Multi-tenant database schema, Eloquent models, composite indexes, and `BelongsToTenant` global scope trait built.
- Database migrated and seeded (`php artisan migrate:fresh --seed`) with:
  - Platform SuperAdmin (`superadmin@demo.com` / `password`)
  - 2 Demo Companies ("Acme Cloud" on Pro plan, "Nexus Retail" on Free plan)
  - Company Admins, Support Agents, Customers, Departments, SLA Policies, Tickets, Messages, and overdue SLA test records.
- **Day 2 (DONE):** Sanctum auth (`login`, role-based `demo-login`, `logout`, `me`), Service-Repository ticket CRUD API with filters/pagination/SLA due dates, customer-scoped visibility, internal-note filtering, Departments/Agents endpoints, and Dashboard Stats.
- **Day 3A (DONE):** Redis-queued Gemini AI ticket auto-triage job (`summary`, `urgency`, `sentiment`) dispatched `->afterCommit()` with scalar IDs, explicit `company_id` scoping in worker mode, strict JSON schema validation, rate-limit/retry backoff, and deterministic fallback.
- **Day 3B (DONE):** `sla:escalate-breaches` command scheduled every 5 minutes in `routes/console.php` with `withoutOverlapping(10)->onOneServer()`, cross-tenant overdue ticket queries without N+1, idempotent `ticket_escalations` audit records, and feature tests.
- **Day 3C (DONE):** Stripe/Razorpay webhook billing handler with raw HMAC signature verification (incl. Stripe timestamp tolerance), event-ID idempotency via unique ledger + `insertOrIgnore`/`lockForUpdate`, explicit tenant resolution without auth session assumptions, plan/status/period updates, and `200/400/403/500` HTTP outcomes. Covered by `tests/Feature/BillingWebhookTest.php` (full suite: 9 tests, 38 assertions passing; Pint clean).

## 4. Remaining Roadmap (Pick Up at Day 4)
- **Day 2 (DONE):** Laravel Auth & 1-Click Demo Login (`/api/v1/auth/demo-login`), Service-Repository Ticket CRUD API, Role-based visibility (hiding `is_internal_note` from customers), Departments/Agents endpoints, and Dashboard Stats.
- **Day 3A (DONE):** Redis queues & Gemini API **AI Ticket Auto-Triage** job (`summary`, `urgency`, `sentiment`) using `->afterCommit()`, scalar IDs, explicit `company_id` scoping in console/worker mode, strict JSON schema validation, rate-limit/retry backoff, and deterministic fallback.
- **Day 3B (DONE):** **5-Minute SLA Breach Escalation** scheduled command registered in `routes/console.php` with `withoutOverlapping()`, querying overdue open tickets across tenants without N+1 queries, idempotent escalation state, and audit logging.
- **Day 3C (DONE):** **Stripe / Razorpay Webhook Billing Handler** with raw signature verification, event-ID idempotency, tenant subscription plan updates without auth session assumptions, and proper HTTP status codes.
- **Day 4 (DONE):** Build `/realtime-service` (Node.js + Express + Socket.io + Redis Pub/Sub) for live chat messages, typing indicators, and online status.
- **Day 5:** Build `/frontend` React + Shadcn/UI workspace (1-click Demo Login buttons, 3-column Agent Helpdesk UI, real-time Socket.io chat, Admin SLA analytics charts).
- **Day 6:** Write Pest feature tests (multi-tenant isolation, SLA cron, webhooks) + production `docker-compose.yml`.
- **Day 7:** Deploy (Vercel + Render/Railway/VPS), polish `README.md` with architecture diagram, and record 90-second demo video.

## 5. Exact Prompt to Resume Day 4 in OpenCode
> "Read AGENTS.md and PROGRESS.md. Day 1-3 are complete. Now build Day 4 inside `realtime-service/`: Node.js + Express + Socket.io + Redis Pub/Sub for live chat messages, typing indicators, and online status, integrated with the Laravel backend. Use strict TypeScript, validation, and tenant-scoped rooms. Also run `php artisan migrate` in `backend/` to apply the Day 3B/3C migrations locally."
