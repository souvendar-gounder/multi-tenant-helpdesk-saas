# Project Architecture & Rules
- Stack: Laravel 13 (API-only), MySQL, Redis, Node.js + Socket.io (real-time), React + TypeScript + Tailwind + Shadcn/UI.
- Architecture: Multi-tenant B2B Helpdesk & SLA Ticketing System. Every tenant table MUST include `company_id` and use a global scope.
- Laravel Rules: Strict PHP 8.3 types (`declare(strict_types=1);`), thin controllers, Service-Repository pattern, FormRequests for validation, API Resources for JSON responses. Always eager-load relationships (`with()`) to prevent N+1 queries.
- React Rules: Functional components, strict TypeScript interfaces, TanStack Query for API calls, Shadcn/UI components.
- Workflow: Always explain your file plan briefly before creating or editing multiple files.

## Learning Log (`LEARNING_LOG.md`)
- Do NOT write to `LEARNING_LOG.md` during normal questions, debugging, or general chat.
- ONLY append to `LEARNING_LOG.md` when the user explicitly asks to save/log/record a walkthrough, design plan, or learning note (for example: "log this to LEARNING_LOG.md" or "save the pre-build walkthrough to LEARNING_LOG.md").
- Log at most ONE entry per module/feature before building it (skip if an entry for that exact module/feature already exists unless the user explicitly asks to update it).
- Keep the entry concise: how it works, key trade-offs/edge cases (multi-tenant scoping, idempotency, failure modes), and 2–3 self-check questions. Do not modify application code unless explicitly requested.