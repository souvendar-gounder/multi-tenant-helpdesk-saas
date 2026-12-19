# Learning Log

## 2026-12-05 — Day 3B: 5-Minute SLA Breach Escalation (pre-build walkthrough)

Scope: `routes/console.php` scheduling + a new `sla:escalate-breaches` command. No application code changed yet.

### 1. Scheduling: `routes/console.php` + `withoutOverlapping()`

Laravel 13 registers `routes/console.php` via `->withRouting(commands: ...)` in `bootstrap/app.php:12`. Schedule a real command class (`app/Console/Commands/EscalateSlaBreaches.php`, auto-discovered) rather than a closure: testable, has an exit code, and can be run manually.

```php
use Illuminate\Support\Facades\Schedule;

Schedule::command('sla:escalate-breaches')
    ->everyFiveMinutes()
    ->withoutOverlapping(10)   // cache lock TTL = 10 min (> 5 min interval)
    ->onOneServer()            // only with a shared cache (MySQL/Redis)
    ->appendOutputTo(storage_path('logs/sla-escalation.log'));
```

- `withoutOverlapping()` uses the cache lock store (`config/cache.php` default `database`, `cache_locks` table exists). It prevents two runs from stacking. The TTL must be longer than a normal run but shorter than forever; if a run can exceed the TTL, shrink the batch (`chunkById`) or raise the TTL.
- `onOneServer()` only helps multi-server deployments when the cache is shared. With `CACHE_STORE=database` (current `.env`) it is safe; with the `array`/`file` store it is not truly cross-server.
- Keep the command in the foreground unless output/monitoring moves to logs; `runInBackground()` hides exit codes from the scheduler (`onFailure`).

### 2. Querying overdue open tickets across tenants without N+1

Console mode intentionally disables tenant scoping: `TenantScope.php:18-20` and `BelongsToTenant.php:20-22` return early when `app()->runningInConsole()`. Therefore the command MUST use `withoutGlobalScopes()` AND put `company_id` in every query/write explicitly. Never rely on `auth()` in a command/queue worker.

```php
$now = now();

Ticket::query()
    ->withoutGlobalScopes()
    ->select(['id','company_id','priority','status','first_response_due_at',
              'resolution_due_at','assigned_agent_id','department_id','created_at'])
    ->whereIn('tickets.status', ['open','in_progress'])
    ->where(function ($q) use ($now) {
        $q->where(fn ($q) => $q->whereNotNull('tickets.first_response_due_at')
                                ->where('tickets.first_response_due_at', '<', $now)
                                ->whereDoesntHave('escalations', fn ($e) =>
                                    $e->where('company_id', DB::raw('tickets.company_id'))
                                      ->where('metric', 'first_response')))
          ->orWhere(fn ($q) => $q->whereNotNull('tickets.resolution_due_at')
                                ->where('tickets.resolution_due_at', '<', $now)
                                ->whereDoesntHave('escalations', fn ($e) =>
                                    $e->where('company_id', DB::raw('tickets.company_id'))
                                      ->where('metric', 'resolution')));
    })
    ->with([
        'company:id,name',
        'department:id,name',
        'assignedAgent:id,name,email',
        'escalations:id,ticket_id,company_id,metric',
    ])
    ->orderBy('tickets.id')
    ->chunkById(500, function ($tickets) use ($now) { /* ... */ });
```

- Dedupe per **metric**: a ticket can breach first-response, then later resolution. A blanket `whereDoesntHave('escalations')` would wrongly skip the second breach.
- N+1 avoidance: eager-load company/department/agent/escalations, and preload all SLA policies into an in-memory map with one query:
  `SlaPolicy::withoutGlobalScopes()->get()->keyBy(fn ($p) => $p->company_id.'|'.$p->priority)`.
  Then lookups are O(1) with zero per-ticket queries.
- Add covering indexes later: existing indexes are `(company_id,status)` etc. (`create_tickets_table.php:33-36`) but none on due dates. Add e.g. `(status, first_response_due_at)`, `(status, resolution_due_at)`, and `(company_id,status,resolution_due_at)`.

### 3. Console-mode tenant scoping (`company_id`)

- Every SELECT, UPDATE, INSERT and notification must carry `company_id` from the ticket (`$ticket->company_id`), never from a session/user.
- Writes to child records (escalation row, note, audit row) must repeat `company_id` and be guarded by `where('company_id', $ticket->company_id)`.
- Tests also run in console mode, so `TenantScope` is bypassed there too; feature tests must assert explicit scoping rather than assuming the global scope protects data.
- Missing/`null` `company_id` should skip the ticket and log, not silently write a tenant-less record.

### 4. Idempotency (at-least-once scheduler)

- Source of truth: a unique DB constraint, not the cache lock. Add `ticket_escalations` with `UNIQUE (ticket_id, metric)`.
- Insert with `firstOrCreate`/`insertOrIgnore` inside a transaction; only perform side effects (priority bump, note, event) when `wasRecentlyCreated === true`. This makes manual reruns and retries safe.
- Alternative/extra guard: atomic compare-and-set on the ticket, e.g. `Ticket::whereKey($id)->whereNull('sla_escalated_at')->update([...])`; proceed only if 1 row changed.
- `withoutOverlapping()` prevents concurrent runs; the unique constraint handles crashes after the lock expires and duplicate deliveries. They solve different problems — keep both.
- Cap priority at `critical`; if already at cap, still record the audit row but make the ticket update a no-op.

### 5. Audit / escalation state (per ticket, one transaction)

Recommended table `ticket_escalations`:
`id, company_id, ticket_id, metric ('first_response'|'resolution'), old_priority, new_priority, due_at, breached_minutes, triggered_by ('scheduler'), created_at` + `UNIQUE(ticket_id, metric)`.

Per ticket, inside `DB::transaction`:
1. `Ticket::withoutGlobalScopes()->whereKey($id)->where('company_id', $companyId)->lockForUpdate()->first()`; re-check status is still open/in_progress and the metric is still overdue (it may have changed since the chunk read).
2. `firstOrCreate` the escalation row; bail if it already existed.
3. Raise priority one level (low→medium→high→critical) and/or set `escalated_at` on the ticket with `company_id` in the `where`.
4. Append audit trail. Note: `ticket_messages.user_id` is NOT nullable (`create_ticket_messages_table.php:20`), so a system note needs a real user or a schema change. Cleaner: treat `ticket_escalations` as the audit record and/or add a dedicated `audit_logs` table with a nullable/system actor.
5. After commit only: dispatch notification/realtime event (`->afterCommit()`).

### 6. Failure handling

- Wrap each ticket in try/catch; log `ticket_id`, `company_id`, `metric`, exception; continue the batch. One poisoned ticket must not abort the run.
- One transaction per ticket (short locks), not one transaction for the whole chunk.
- Do not let `lockForUpdate()` wait indefinitely; keep transactions small and avoid external HTTP/Socket calls inside them.
- Count successes/failures; return `self::FAILURE` if any ticket failed so scheduler `onFailure`/monitoring fires. Reruns are safe because escalation is idempotent.
- Handle missing SLA policy, null due dates, and timezone consistently (store UTC; current app default is UTC).
- Watch an interaction with Day 3A: `TriageTicketJob` can recalc due dates when priority changes. Re-read/lock the ticket in the transaction and re-verify due dates so a stale chunk row cannot produce a false breach.

### 7. End-to-end flow

`every 5 min` → `withoutOverlapping(10)` → command → one query for overdue open tickets (explicit `company_id`, eager loaded, policy map) → per ticket: lock + re-check → insert unique escalation → bump priority/update ticket → audit row → after commit notify → summary log.

### Self-check

1. Why must the command add `company_id` manually even though `TenantScope` exists?
2. What could still duplicate an escalation if only `withoutOverlapping()` is used, and which DB constraint fixes it?
3. Where would an N+1 hide in this flow, and how do eager loading + the policy map eliminate it?
4. What happens if a ticket is resolved between the chunk read and the per-ticket transaction?

## 2026-12-05 — Day 3C: Stripe/Razorpay Webhook Billing Handler (pre-build walkthrough)

Scope: public `/api/v1/webhooks/{stripe,razorpay}` endpoints + billing service/repository + `billing_webhook_events` audit table. No application code changed yet.

### 1. Verify the raw signature before parsing or acting

- Register the webhook routes in `routes/api.php` OUTSIDE the `auth:sanctum` group (`routes/api.php:16-29`). API routes are stateless (no session/CSRF), so no authenticated user is assumed and there is no auth redirect.

```php
Route::post('webhooks/stripe', StripeWebhookController::class);
Route::post('webhooks/razorpay', RazorpayWebhookController::class);
```

- Read the raw body exactly once: `$rawBody = $request->getContent();`. Do NOT call `$request->all()`, `$request->json()`, or FormRequest validation before verifying — those parse/transform the bytes the signature covers.
- Stripe: `stripe/stripe-php` is not in `composer.json` yet; add it or implement HMAC manually. With the SDK:
  `Stripe\Webhook::constructEvent($rawBody, (string) $request->header('Stripe-Signature'), (string) config('services.stripe.webhook_secret'), 300);`
  The SDK checks the `t=` timestamp (replay window) and `v1=` HMAC-SHA256 and throws on a bad/missing signature. A manual implementation must use `hash_equals()`.
- Razorpay: `X-Razorpay-Signature` is HMAC-SHA256 of the raw body with the webhook secret:
  `hash_equals(hash_hmac('sha256', $rawBody, $secret), (string) $request->header('X-Razorpay-Signature'))`.
  The event id is the `X-Razorpay-Event-Id` header (not guaranteed to be in the JSON body).
- Secrets live in `config/services.php` via env (`STRIPE_WEBHOOK_SECRET`, `RAZORPAY_WEBHOOK_SECRET`); never in the DB or URL. Missing config = 500 (misconfiguration); bad/missing signature = 400 with no detail.
- Only after verification: `json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR)` and validate required fields (`id`, `type`/`event`, `data.object`). Separate endpoint per provider keeps each secret/verification path isolated.

### 2. Deduplicate replayed events idempotently

Add `billing_webhook_events`:
`id, company_id (nullable), provider enum('stripe','razorpay'), provider_event_id, event_type, provider_event_created_at, payload json, signature_verified bool, status enum('received','processed','ignored','failed'), error text nullable, processed_at, timestamps`
with `UNIQUE(provider, provider_event_id)` and an index on `(company_id, created_at)`.

- Claim and apply inside one `DB::transaction`: `insertOrIgnore` the event row; if inserted, process and mark `processed` in the same transaction.
- If the insert returns 0, `lockForUpdate()` the existing row:
  - `processed`/`ignored` → return 200 duplicate, no side effects.
  - `failed`/`received` → safe to retry, or return 200 if you prefer the provider not to retry.
- Commit the event row and tenant state together. On exception, mark the event `failed` in a separate transaction, log context, and return 500 so the provider retries. The unique key makes delivery at-least-once but never double-applies.
- Store the raw payload for audit/reconciliation, but do not log secrets or sensitive card data.
- The unique constraint is the real concurrency guard; a cache lock is not a substitute.

### 3. Resolve the tenant without an authenticated session

- Webhooks have no `auth()`, so `TenantScope` does not filter (`app/Models/Concerns/TenantScope.php:22-27`) and the `BelongsToTenant` creating hook has no user. Never rely on the global scope: use `withoutGlobalScopes()` plus an explicit `company_id`.
- Preferred lookup: the provider customer id persisted on the tenant →
  `Company::withoutGlobalScopes()->where('stripe_or_razorpay_customer_id', $customerId)->first()`.
  The current single column is ambiguous if both providers are active (`create_companies_table.php:21`); prefer `stripe_customer_id` + `razorpay_customer_id` (or `billing_provider` + id) before launch.
- For `checkout.session.completed`, `metadata.company_id` can identify the tenant (set when creating the checkout), but cross-check it against the customer mapping and provider id before updating. A mismatch is rejected (400/403) and logged; never let the payload pick an arbitrary tenant.
- Unknown customer/company: choose deliberately — 200 + store for reconciliation if permanently unmappable, or 404/500 to retry if the tenant may be created moments later.

### 4. Update subscription/plan state safely

- Keep an explicit allowlist mapping in config (e.g. `services.stripe.plan_map[price_id] => 'pro'`), not raw provider strings; validate the target against the `companies.plan` enum (`free|pro|enterprise`).
- Inside `DB::transaction`, `Company::withoutGlobalScopes()->whereKey($companyId)->lockForUpdate()->first()`, then update only whitelisted columns (`plan`, `trial_ends_at`, customer id, optionally `subscription_status`/`current_period_end`). Never mass-assign the payload.
- Event mapping: `checkout.session.completed` activate the mapped plan + persist the customer id; `customer.subscription.updated` re-map the price to a plan; `customer.subscription.deleted` → free (or keep until `current_period_end`); `invoice.payment_failed` keep the plan and mark past-due/log (do not instantly downgrade); `invoice.paid` extend the period; unknown type → record `ignored`, return 200.
- Out-of-order deliveries: store `provider_event_created_at` and skip applying an event older than the last applied event for that company/aggregate. Stripe timestamps are not globally ordered, so keep the guard per aggregate.
- Setting the same plan is naturally idempotent; period/credit changes are not, so rely on the event table plus the timestamp guard.
- Apply side effects (email, realtime broadcast, queues) only after commit (`DB::afterCommit` / `->afterCommit()`).

### 5. HTTP status codes

- 200: valid signature and event processed, duplicate already processed, or intentionally ignored event type.
- 400: missing/invalid signature, malformed JSON, missing required fields.
- 403 (or 400): valid signature but tenant/customer mismatch (log security context).
- 500: secret not configured or unexpected DB/processing failure → provider retries.
- Avoid auth middleware on these routes (it would return 401/redirect) and avoid 422 for webhook shape errors; providers typically retry any non-2xx. Never return 200 when the signature failed.
- Keep response bodies minimal (`{"received":true}`); no stack traces or internals.

### Edge cases / failure modes

Replayed or duplicate event ids, concurrent deliveries for the same company, Stripe secret rotation (multiple `v1` signatures), clock skew beyond tolerance, unknown price id, unknown customer, delayed out-of-order events, partial DB failure after processing starts, trial/per-period-end semantics, and one customer-id column shared by two providers.

### Self-check

1. Why must the raw body come from `getContent()` instead of `$request->all()`, and what exactly does the Stripe signature cover?
2. Where does idempotency live, and why is `UNIQUE(provider, provider_event_id)` stronger than an `if exists` check?
3. How would a forged `metadata.company_id` be caught when there is no authenticated user?
4. Which failures should return 200 vs 500 for correct provider retry behavior?

## 2026-12-10 — Day 4: `/realtime-service` auth, tenant isolation, Pub/Sub, presence (pre-build walkthrough)

Scope: `realtime-service/` (Node.js + Express + Socket.io + Redis Pub/Sub). No application code changed yet; directory is currently empty.

### 1. Authentication: derive identity from the token, never from the client

- Handshake auth: client sends the Sanctum personal access token via `socket.handshake.auth.token` (or `Authorization: Bearer …`). Never in the query string (leaks into logs/proxies).
- Verify server-side in `io.use(...)` before `connection`. Two clean options:
  - **Internal HTTP verify (recommended):** Node calls a backend-only endpoint (`POST /api/v1/internal/realtime/auth`) with a service-to-service secret header (constant-time compare via `crypto.timingSafeEqual`, restricted to the private network). Laravel returns `{ userId, companyId, roles[], abilities[], expiresAt }` using the normal Sanctum lookup, so all token logic stays in one place.
  - **Direct DB lookup:** Sanctum stores the token as SHA-256 in `personal_access_tokens.token`; Node can `sha256(rawToken)` and join `users` to get `company_id` + roles (`GetRoles` via Spatie). Avoids an HTTP hop but couples Node to the schema and duplicates revocation/expiry rules.
- Cache verification by token hash in Redis with a short TTL (e.g. 30–60s) to cut load, but always honour `expires_at` and re-check on reconnect. A revoked/logged-out token is only noticed on next revalidatoin unless Laravel publishes an `auth.revoked` event (optional stretch).
- On success attach `socket.data = { userId, companyId, roles, abilities }`. On failure `next(new Error('UNAUTHORIZED'))` and disconnect. Never accept `company_id`/`user_id`/`roles` from the client payload.
- `User.company_id` can be `null` for a platform SuperAdmin; reject `companyId == null` from tenant rooms (or give SuperAdmin an explicit observability path, not implicit access).

### 2. Tenant room isolation: namespaced rooms + server-side authorization (defence in depth)

- Room scheme: `company:{companyId}` (tenant-wide), `company:{companyId}:ticket:{ticketId}`, and `company:{companyId}:ticket:{ticketId}:agents` (agent-only). Because `companyId` is baked into every room name, a routing bug alone cannot fan a message into another tenant.
- Join `company:{companyId}` automatically on connect (from verified token). Never auto-join ticket rooms.
- Client requests `subscribe:ticket { ticketId }`. Server validates **before** `socket.join`: the ticket row's `company_id` equals `socket.data.companyId` (belt-and-braces even though the token drives it), then role rules — agents/admins may join; a `customer` may join only tickets where `customer_id === userId`; internal-note visibility only for the `:agents` room. Reject with an ack error, do not silently join.
- Never expose `io.emit()`/broadcast-to-all. Every emit targets a room derived on the server. Clients never supply a room name.
- Unsubscribe/leave on `unsubscribe:ticket` and on disconnect.
- Redis relay must also re-verify: the envelope's `company_id` must equal the channel's `companyId`; a mismatch is a security log + drop, not a reroute.

### 3. Redis Pub/Sub topology for ticket/chat messages

- Two distinct responsibilities, kept separate:
  - **Laravel → Node domain events** (message created, ticket updated/escalated): custom channels `realtime:v1:company:{companyId}`. Node uses one dedicated subscriber connection with `psubscribe realtime:v1:company:*` (avoids per-company subscribe churn). On each message parse → validate → `io.to('company:'+cid).emit(...)` (or the ticket/agents room).
  - **Node ↔ Node ephemeral events** (typing, presence): `@socket.io/redis-adapter` so `socket.to(room).emit(...)` crosses nodes without a second hand-rolled publish path.
- Redis connection topology matters: a connection in subscriber mode cannot run normal commands. Use separate clients: one dedicated subscriber (psubscribe), one normal client for presence keys, and the adapter's own pub/sub pair. `ioredis` auto-resubscribes on reconnect, but re-subscribe explicitly and re-reconcile presence after a Redis outage.
- Envelope v1 (versioned, discriminated union): `{ v: 1, event: 'ticket.message.created' | 'ticket.updated' | 'ticket.escalated' | 'ticket.typing', company_id, ticket_id?, actor_id?, event_id, occurred_at, payload }`.
  - Laravel must fill `company_id` from the **model**, not the request, and publish only after commit (`->afterCommit()`), mirroring the Day 3A/3C rule.
  - Node routes using envelope `company_id`/`ticket_id`, not client input. `event_id` enables client/server dedupe; `occurred_at` lets clients drop stale/out-of-order events.
  - Internal notes: never send to the general ticket room. Publish targeted at `…:agents` (or gate on `is_internal_note` and emit only to the agents room). The server, not the UI, enforces hiding from customers.
- Messages remain authored/persisted through the Laravel REST API (`POST /tickets/{id}/messages`); Socket.io only relays. This keeps validation, tenancy and persistence in one place and makes missed-event recovery just a REST delta fetch.

### 4. Typing indicators

- Client emits `typing:start`/`typing:stop { ticketId }`; server re-checks ticket membership (same rules as subscribe), then `socket.to(ticketRoom).emit('ticket:typing', { ticketId, userId, isTyping })` so the sender is excluded.
- Ephemeral only — never persisted. Throttle per socket (e.g. coalesce to one `typing:start` per ~2s) and auto-stop with a server-side idle timer (~4–5s) plus the client's own timeout, so a dropped `stop` cannot leave a permanent spinner. Clear timers on `typing:stop`, `unsubscribe`, and disconnect.
- Coalescing + drop-on-backpressure; typing must never queue unbounded behind real messages.
- Multi-node delivery via the Redis adapter (same as presence), not the domain-event channel, to avoid duplicate/echoed publishes.

### 5. Online/offline presence (clean transitions, no flapping)

- Track a per-user **connection count**, not a boolean: `presence:{companyId}:{userId}` with a TTL (e.g. 30s). Multiple tabs/devices are the common case; a boolean flaps on one tab closing.
- Connect: atomic `INCR` + `EXPIRE` (Lua script to set count and TTL together). Heartbeat every ~15s refreshes the TTL. Disconnect (`disconnecting`, which still has the room list): atomic `DECR`, delete at zero.
- Emit `presence.changed { userId, isOnline }` **only on 0→1 and 1→0 transitions**, debounced a few seconds to absorb reconnect storms, and only to the user's `company:{companyId}` room. Cross-tenant presence leaks are avoided by scoping the key and the room by `company_id`.
- Crash/scale-down: the TTL prevents permanent ghosts. TTL expiry does not publish an event by itself, so run a short periodic sweep (or Redis keyspace notifications) to emit offline when a key disappears. Do **not** make the DB `users.is_online` the source of truth (write churn, multi-node races); update it best-effort/asynchronously if the UI needs a cold-start value.
- Reconcile presence from Redis on Node boot/reconnect so a restart doesn't report everyone offline.
- Honour privacy/role rules if needed (e.g. customers only see agents, not other customers) by filtering the company-room broadcast, not by leaking then hiding client-side.

### 6. Reconnects and disconnects

- `socket.disconnect()` on auth failure; rely on client reconnect with exponential backoff. Each reconnect is a fresh handshake → re-run auth, re-join `company:{cid}`, discard old ticket subscriptions, re-request them.
- Do **not** depend on missed events being replayed. On reconnect the client fetches a REST delta (`?since=…` / `last_message_id`) and reconciles, then re-subscribes. Socket.io `connectionStateRecovery` can reduce a brief gap but is best-effort (adapter-dependent) and not a correctness guarantee.
- Disconnect cleanup: clear typing timers, decrement presence, rely on Socket.io to drop room membership. On `SIGTERM`/`SIGINT`: stop accepting connections, best-effort decrement presence, close the HTTP server and Redis clients with a timeout.
- Token expiry/revocation surfaces on the next handshake; optionally also on a periodic revalidation or an `auth.revoked` Pub/Sub event. Kick the socket if identity/company no longer matches.
- Distinguish transient disconnect from logout: don't delete presence history on a transient drop; the ref-count + TTL handles it.

### 7. Malformed payloads and abuse

- Validate **every** inbound socket event with Zod (`z.infer` gives the TS type) inside a `safeHandler` wrapper: `try/catch`, unknown event → log + ignore, invalid → `ack({ ok: false, error: 'VALIDATION_ERROR' })`. Never throw raw errors or echo stack traces to the client.
- Bound inputs: integer IDs, enum closure reasons, `body` length cap, reject/strip unknown fields (`z.strict()` where safe), cap attachment arrays. Validate before any DB/RBAC lookup.
- Redis messages: `JSON.parse` in try/catch, then envelope Zod validation, size cap, channel-vs-envelope `company_id` equality; drop + structured log on failure so one poisoned message cannot kill the subscriber. Optional dead-letter list for forensics.
- Rate limit per socket (token bucket) and per IP on handshake; disconnect abusive clients; coalesce typing. Dedupe by `event_id` (short-lived Redis set per room or client-side) to make at-least-once delivery safe.
- Acks: use Socket.io acknowledgements for client→server actions (`{ ok, error?, data? }`) so the UI knows a lease/subscribe failed instead of silently assuming success.

### 8. Strict TypeScript typing

- One `types/events.ts` defining `ServerToClientEvents`, `ClientToServerEvents`, `InterServerEvents`, and `SocketData { userId; companyId; roles; abilities }`, then `Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>`. This types `socket.data`, `emit`, and `on` end-to-end and removes casts.
- Runtime + compile-time share a source of truth: Zod schemas for env config and every payload, with `type X = z.infer<typeof xSchema>`. Envelope is a discriminated union on `event`; route with an exhaustive `switch` and a `never` default.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`. No `any`; `unknown` at all boundaries (Redis, socket payloads, HTTP) then narrowed by Zod.
- Validate `process.env` (port, Redis URL, backend verify URL, shared secret, allowed origins) at boot and fail fast with a typed config object.

### 9. End-to-end flow

`connect` → handshake token → verify (HTTP/DB) → set `socket.data` → join `company:{cid}` → client `subscribe:ticket` (server checks company + role + own-ticket) → join ticket/agents room → typing via adapter (`socket.to(room)`) → message persisted by Laravel → Laravel publishes `realtime:v1:company:{cid}` after commit → Node validates envelope → `io.to(room).emit` (agents-only for internal notes) → presence ref-count in Redis + debounced transition broadcasts to the company room → disconnect/reconnect re-auths and REST-delta reconciles.

### Edge cases / failure modes

Account `company_id = null`; multi-tab presence; token revoked mid-session; Redis outage/reconnect (resubscribe + presence reconcile); duplicate/out-of-order events (`event_id`/`occurred_at`); forged `company_id` or ticket of another tenant; internal note leak via the general room; oversized/typo'd payloads; typing `stop` never arriving; server crash leaving presence ghosts (TTL + sweep); `io.emit` accidentally broadcasting across tenants.

### Self-check

1. Why must `company_id` come from the verified token (and the published model) rather than the client payload, and where are the two re-checks before a broadcast?
2. Why use `psubscribe realtime:v1:company:*` for Laravel events but the Redis adapter for typing/presence instead of one channel for everything?
3. How does a ref-count + TTL presence scheme avoid flapping and ghost users across multi-tab and crash scenarios, and what emits the offline transition on TTL expiry?
4. Why is a REST delta fetch on reconnect required even with `connectionStateRecovery`, and how do `event_id`/`occurred_at` make relay idempotent?
5. Where do internal notes get filtered — server room targeting or client UI — and why?
## 2026-12-16 - Day 5: Frontend (React + Vite + TS + Tailwind + Shadcn/UI + TanStack Query) pre-build walkthrough

Scope: `/frontend` SPA consuming Laravel `/api/v1` and `realtime-service` Socket.IO. No application code changed yet.

### 1. Planned structure (role/feature boundaries)
- `src/app/`: router, providers (`QueryClientProvider`, auth, theme/toaster), route guards.
- `src/features/auth/`: login page, 1-click demo-login buttons (`CompanyAdmin`/`SupportAgent`/`Customer` -> `POST /auth/demo-login`), session bootstrap (`GET /auth/me`), logout.
- `src/features/tickets/`: 3-column agent helpdesk (queue + conversation + context), ticket filters/details/message mutations.
- `src/features/dashboard/`: admin SLA analytics cards/charts.
- `src/lib/api/`: typed fetch/axios wrapper (base URL, JSON, Bearer token, 401/403 normalization), endpoint functions, DTO types matching Laravel Resources.
- `src/lib/socket/`: typed Socket.IO client, event handlers, reconnect/re-subscribe helpers.
- `src/components/ui/`: Shadcn primitives only; feature components compose them.

### 2. Auth/session & role-based access
- Session state holds `{token, user}`; token stored in memory + `sessionStorage` (survives refresh, cleared on tab close) to limit persistence risk; never store secrets beyond Sanctum token.
- App boot: if token exists, call `GET /auth/me`; success hydrates user (`id, company_id, roles`), failure clears session.
- 1-click demo login calls `POST /auth/demo-login {role}`; normal login calls `POST /auth/login`; both use same token handler.
- Route guards: unauthenticated -> `/login`; role gates (`Customer` -> customer ticket view, `SupportAgent/CompanyAdmin/SuperAdmin` -> helpdesk, admin-only analytics). UI gating is convenience only; backend remains authority.
- On logout (`POST /auth/logout`) or 401: disconnect socket, clear token, `queryClient.clear()` (prevents tenant data leaking into next session).

### 3. Tenant-safe data fetching/caching (TanStack Query)
- Query keys are tenant/user-scoped by session identity, e.g. `['me']`, `['tickets',{companyId,role,filters,page}]`, `['ticket',{companyId,ticketId}]`, `['departments',{companyId}]`, `['agents',{companyId}]`, `['dashboard','stats',{companyId,range}]`.
- Central `queryFn` injects bearer token; never send `company_id` as trust input (backend derives tenant from token/global scope).
- Defaults: sensible `staleTime` (lists short, stats moderate), retry off/on 401, refetch on reconnect for active queries.
- Mutations (`POST /tickets`, `PATCH /tickets/{id}`, message send): invalidate affected keys; optimistic updates only where safe (message append uses temp clientMessageId then reconciles by server id).
- Pagination/filter state lives in URL/search params so queue is shareable and back/forward-safe.

### 4. 3-column Agent Helpdesk UI
- Left: ticket queue (status/priority/assignee/search filters), SLA badge, unread/updated indicators; selects ticket via URL (`/app/tickets/:id`).
- Middle: conversation thread + composer; shows AI triage (`summary/urgency/sentiment`) and SLA panel (first-response/resolution due, breached/escalated state). Internal-note toggle visible only to staff; server still enforces.
- Right: customer/context panel (customer/company/department, assignee, timestamps, recent ticket metadata).
- Responsive: collapse to tabs/drawers on small screens; loading/empty/error skeletons per panel (no layout jump).

### 5. Real-time Socket.IO integration
- Connect only after auth; handshake `auth: { token }` to realtime service (`/socket.io`). On `connection:ready`, store `onlineUserIds` and `heartbeatIntervalMs`; start heartbeat emit.
- On ticket select: `ticket:subscribe {ticketId}` (ack handled); on leave/unmount: `ticket:unsubscribe`.
- `chat:message`: if message belongs to active ticket, upsert into `['ticket',...]` cache by id/clientMessageId (dedupe; ignore duplicates). Optionally invalidate ticket list preview/unread counters.
- Send message: prefer REST `POST /tickets/{id}/messages` for persistence/source of truth, or socket `chat:message` ack path if chosen consistently; UI reconciles pending -> confirmed and surfaces ack errors.
- Typing: emit `typing:start/stop` with local throttle/debounce; on `ticket:typing` show indicator only for same ticket and other users; auto-expire stale typing state.
- Presence: handle `presence:update`/`presence:sync` into a normalized set/map; render online badges in queue/context.
- Reconnect: Socket.IO backoff enabled; on reconnect re-auth handshake happens automatically, then re-subscribe active ticket, refresh presence snapshot, and refetch active ticket/messages + queue (REST is reconciliation source of truth). Handle `server:error`/disconnect by surfacing status and disabling composer when offline.

### 6. Admin SLA analytics charts
- Data source: `GET /dashboard/stats` (TanStack Query), typed response contract; no client-side tenant params.
- UI: Shadcn cards for KPIs (open, breached, due soon, avg response/resolution, escalation counts) + charts (Recharts via Shadcn chart wrappers) for trend/breakdown by status/priority/SLA.
- States: loading skeleton, empty, error/retry; auto-refresh/poll conservatively or refetch on window focus.
- Access: admin/agent-only view; customers never see aggregate tenant stats.

### Key trade-offs / edge cases
- Cache isolation: clearing query cache on auth change is simpler and safer than complex key partitioning alone.
- Internal notes: backend filters (API + realtime room) are authoritative; frontend hides controls/rendering for customers but must tolerate absent fields.
- Realtime correctness: socket events are at-least-once/possibly missed; REST refetch reconciles. Dedupe by message id/clientMessageId.
- Multi-tab/token expiry: 401 or socket auth failure forces clean re-login; avoid silent cross-tenant cache reuse.
- Socket send vs REST send: REST keeps persistence semantics explicit; socket path must handle ack timeout/idempotent UI state.

### Self-check
1. What state is cleared on logout/401 to guarantee no cross-tenant data leak?
2. If a `chat:message` socket event is duplicated or arrives after reconnect, how does the UI avoid double-rendering and missing messages?
3. Which controls enforce internal-note/privacy rules (backend, realtime rooms, frontend), and which one is authoritative?
