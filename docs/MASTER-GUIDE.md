# CAFlow master guide

Start here if you are new to CAFlow, taking over maintenance, or giving an AI assistant the repository for a task. This guide explains how the pieces fit together and points to the files that define their actual behavior.

## 1. What CAFlow does

CAFlow is a multi-tenant business workspace for Indian retail and clothing businesses. A shop can maintain its catalogue and stock, record purchases and sales, track what customers and suppliers owe, log expenses, and review financial and GST figures. Teams have business-specific roles. The assistant answers questions using authorized business records.

A typical day starts with recording a purchase or receiving stock, continues with posting sales and recording payments, and ends with reviewing inventory, outstanding balances, and reports. The GST module supports preparation and professional review. Payment records describe money already transferred.

**Repository status.** This guide was written against the working tree on 15 December 2026, with committed HEAD at `8c51db0`. That working tree also contained uncommitted UI changes and a dedicated Account Settings page with a display-name update. A clone at that commit may differ. Check `git status --short --branch` and `git log -1 --oneline` before relying on checkout-specific details. Vercel staging preparation is present in code. Hosted operation still has release gates in the [deployment plan](DEPLOYMENT-PLAN.md).

## 2. Read in this order

| Read | Use it for |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Repository rules, protected operations, test policy, and Windows conventions. Read any nested instructions for files you edit. |
| [Root README](../README.md), [backend setup](../backend/README.md), [frontend setup](../frontend/README.md) | Installation, environment, demo login, commands, and local troubleshooting. |
| [Architecture](ARCHITECTURE.md) | API contracts, access rules, session lifecycle, stock, costing, payment and GST rules. |
| [Design system](DESIGN_SYSTEM.md) | Workspace shell, themes, responsive UI, shared controls, and design history. |
| [Tasks](TASKS.md), [roadmap](ROADMAP.md), [audit report](AUDIT-REPORT.md) | Milestone history, unresolved issues, and the evidence behind release blockers. Use the latest remediation notes for current status. |
| [Account transition](ACCOUNT-TRANSITION.md), [deployment plan](DEPLOYMENT-PLAN.md) | Legacy account verification, staging, migrations, operations, and release gates. |

When sources disagree, use the current route, permissions, validators, schema, migration SQL, and tests to establish actual behavior. Use the instructions and the task to establish intended behavior. Report a mismatch before relying on it.

## 3. System map

```mermaid
flowchart LR
  Browser["Browser"] --> Web["Next.js App Router · frontend"]
  Web -->|"Credentialed Axios · /api/v1"| API["Express · backend"]
  API --> Auth["Session, trusted origin, and business permissions"]
  Auth --> Modules["Domain routes, validation, and services"]
  Modules -->|"Prisma / PostgreSQL adapter"| DB[("PostgreSQL")]
  API --> Redis[("Redis rate limits in production")]
  Modules --> Mail["Capture, SMTP, or Brevo"]
  Modules --> AI["Mock assistant or guarded local Gemini"]
```

- **Frontend.** Next.js 16, React 19, TypeScript, and Tailwind 4. [App routes](../frontend/app) define page entry points. The `(workspace)` route group wraps protected screens and is omitted from the URLs. [AuthProvider](../frontend/src/components/AuthProvider.tsx) verifies the session. [Workspace](../frontend/src/components/business/Workspace.tsx) and [BusinessProvider](../frontend/src/components/business/BusinessProvider.tsx) manage navigation, membership selection, and business switching. The [Axios client](../frontend/src/lib/api.ts) is the shared HTTP entry point. Use the [UI components](../frontend/src/components/ui) and [design CSS](../frontend/app/design.css) for interface work.
- **Backend.** Node.js 24, Express 5, strict TypeScript with NodeNext ESM, Zod and Prisma 7. [server.ts](../backend/src/server.ts) handles startup and the function export. [app.ts](../backend/src/app.ts) wires middleware and mounts routers. [Modules](../backend/src/modules) contain domain handlers and services. [Middleware](../backend/src/middleware) contains cross-cutting auth, tenant access, trusted origin, errors, and rate limiting. Runtime imports of local modules use `.js` suffixes.
- **Database.** [schema.prisma](../backend/prisma/schema.prisma) defines relations and constraints. Read [migration SQL](../backend/prisma/migrations) for indexes, historical changes, and constraints such as the append-only audit rule. The [Prisma runtime](../backend/src/lib/prisma.ts) uses the PostgreSQL adapter. The generated client is a build artifact.
- **Automation and operations.** The [root dev launcher](../scripts/dev.mjs) starts both apps. [CI checks](../.github/workflows/checks.yml) verify both packages. The [staging migration workflow](../.github/workflows/staging-migrate.yml) controls database migrations separately from application builds.

## 4. Follow a feature through the repository

The API base is `/api/v1`. The suffixes below are relative to `/api/v1/businesses/:businessId` unless stated otherwise. Endpoint methods, payloads, statuses and query parameters live in the route and validator files.

| Feature | Where users go | Where maintainers start |
| --- | --- | --- |
| Sign-in, verification, recovery, account security | `/register`, `/login`, verification and reset screens | [auth routes](../backend/src/modules/auth/auth.routes.ts), [account service](../backend/src/modules/auth/account.service.ts), [authentication middleware](../backend/src/middleware/authenticate.ts). Personal profile editing in the local working tree uses `/account-settings` and authenticated `PATCH /api/v1/auth/me`. |
| Businesses, roles, teams, and activity | `/onboarding`, workspace switcher, `/settings`, `/accept-invitation` | [business routes](../backend/src/modules/business/business.routes.ts), [team routes](../backend/src/modules/business/team.routes.ts), [permission map](../backend/src/middleware/businessAccess.ts), [audit module](../backend/src/modules/audit). API families include business profiles, `/team` and `/audit-logs`. |
| Categories, products, variants and inventory | `/products`, `/inventory`, stock adjustment, low-stock and movement views | [catalogue routes](../backend/src/modules/catalogue/catalogue.routes.ts), [inventory service](../backend/src/modules/catalogue/inventory.service.ts). API families include `/categories`, `/products` and `/inventory`. |
| Contacts, purchases and invoices | `/customers`, `/suppliers`, `/purchases`, `/sales` | [contact routes](../backend/src/modules/commerce/contacts.routes.ts), [document routes](../backend/src/modules/commerce/documents.routes.ts), [document service](../backend/src/modules/commerce/documents.service.ts). Posting and cancellation are actions on individual documents. |
| Payments, outstanding balances and expenses | Purchase and invoice detail, customer and supplier records, `/expenses` | [payment routes](../backend/src/modules/commerce/payments.routes.ts), [payment amounts](../backend/src/modules/commerce/paymentAmounts.ts), [expense routes](../backend/src/modules/expenses/expenses.routes.ts). Payment history attaches to its document. Expense history has its own list. |
| Overview and financial reporting | `/dashboard`, `/reports` | [dashboard](../frontend/app/(workspace)/dashboard/page.tsx), [financial summary component](../frontend/src/components/business/reports/FinancialSummary.tsx), [report routes](../backend/src/modules/commerce/reports.routes.ts). See `/reports/dashboard`, `/reports/summary`, `/reports/trends.csv`, and the separate inventory, transaction, expense and balance summaries. |
| GST profile, tax registers and compliance | Business settings, purchase and sales forms, `/compliance` | [GST calculations](../backend/src/modules/commerce/gst.service.ts), [compliance report routes](../backend/src/modules/compliance/compliance.routes.ts), [compliance tasks](../backend/src/modules/compliance/compliance.tasks.ts). See `/compliance/report`, `/compliance/register.csv` and `/compliance/tasks`. |
| AI assistant | `/assistant` | [assistant routes](../backend/src/modules/assistant/assistant.routes.ts), [tools](../backend/src/modules/assistant/assistant.tools.ts), [provider](../backend/src/modules/assistant/assistant.provider.ts), [configuration](../backend/src/modules/assistant/assistant.config.ts). Conversations live under `/assistant/conversations`. |
| Local support and scheduled operations | `/status`, local seed, scheduled cleanup | [health endpoints and scheduler](../backend/src/app.ts), [demo seed](../backend/src/scripts/seedDemo.ts), [maintenance service](../backend/src/modules/auth/maintenance.ts). |

### Two paths worth tracing

1. **Open Overview.** The workspace verifies `GET /api/v1/auth/me`, loads the signed-in user's businesses, and resolves the selected membership. Dashboard panels fetch separate tenant-scoped summaries through Axios. A monthly net revenue and gross profit snapshot sits alongside current inventory value and separately labeled totals for transactions, expenses, and balances. The backend chooses which figures the role may access. Follow the dashboard imports and each summary request to see the precise period and scope.
2. **Post a sale and record its payment.** Start at the sales entry page and [DocumentForm](../frontend/src/components/business/transactions/DocumentForm.tsx). Follow the document handler into the transaction where the draft is posted, inventory is deducted, and costing and tax snapshots are retained. On invoice detail, [Payments](../frontend/src/components/business/transactions/Payments.tsx) sends a separate request. The backend locks the posted invoice, validates the remaining balance, and updates its derived settlement status. Recording a payment changes the balance, while posting the invoice is what changes stock.

## 5. Business rules to preserve

### Identity, tenancy and authorization

- A user can belong to multiple businesses. `BusinessMember` connects user and business and defines their role there. The business selector is a preference. The API checks database membership and permission against each requested business ID. Related records use tenant-aware lookups and schema constraints.
- Owners and admins manage business settings and have broad operational access. Team management also checks the acting role against the target role. Employees can work on catalogue, stock, customers, and sales, including customer payment recording. Accountants can read authorized finance data and manage compliance review tasks. Follow the permission map for each operation. Audit access is owner/admin, and restricted inventory costs, purchase records, expenses, reports and assistant access exclude employees.
- Verified email, the signed HttpOnly cookie, and a live session row are required for protected requests. The API owns expiry and revocation. Password resets and changes revoke existing sessions. Business invitations require matching verified email ownership. Recovery and invitation tokens are hashed and single-use.
- State-changing browser requests use the trusted-origin policy. Production applies shared Redis limits and checks Redis availability. Keep request IDs for diagnostics and protect passwords, tokens, cookies, request bodies and connection strings. Transactional audit records carry actor and action IDs with limited metadata, and the database protects audit history from edits.

### Stock, documents and finance

- Use Decimal in financial services and decimal strings at API boundaries. Money generally has two places, stock quantities three, and valuation internals use higher precision. Posting computes official totals on the backend. Preserve the service's half-up rounding order when changing calculations.
- Every product has a variant. Retail uses a simple default variant, clothing supports size/colour combinations, and SKU uniqueness is business-scoped. Product and variant edits handle catalogue info; inventory mutations go through the stock service. Balance and movement update together, with concurrency protection against negative stock.
- Draft documents are editable and have no stock effect. Posting a purchase adds stock, and posting a sale deducts stock. Posting and cancellation are transactional status changes. Cancellation reverses stock where possible, preserves history, and rejects reversal with active payments. Product, contact, tax, and costing snapshots keep historical documents stable.
- Payments may be partial or full. The service checks the locked document balance and uses a stable request ID for retries. Cancelled payments and expenses remain in history and are excluded from active totals. Contact balance aggregates have their own scope, including how customer-linked documents differ from walk-in invoice payment history.
- Costing uses a moving weighted average. Sale COGS is captured at posting, and cancellation follows the inventory service's reversal rules. Pre-costing stock and sales can have unknown costs. Report profit or valuation as unavailable where required, rather than substituting zero. Cash movement describes recorded inflows and outflows. Revenue, profit, receivables, payables, and current inventory value answer different questions.

### GST and the assistant

- The app documents a limited domestic regular-taxpayer scenario with explicit place of supply and stored tax snapshots. GSTIN checks cover format and state consistency. The app distinguishes recorded purchase tax from potential input tax credit. Return summaries are for preparation, manual reminders need review, and historical or exceptional cases may require an accountant. The [GST section of Architecture](ARCHITECTURE.md#gst-and-compliance-assistance) links to the official references for this workflow.
- Assistant conversations belong to both a user and a business. Tools use a server-owned tenant identity and enforce permissions. They are read-only and provide periods, sources, and limitations. The mock provider is the default. Real Gemini is guarded to explicitly verified synthetic local `caflow_test` in development. Every provider call, including tool follow-ups, consumes quota.
- Interactive financial and GST reports have explicit safety bounds. Authorized CSV routes stream bounded batches. Preserve accuracy and explicit failures when a reporting limit is reached.

## 6. Run, verify and troubleshoot

1. Install **Node.js 24** and configure local PostgreSQL as described in the [root README](../README.md). Run `npm ci` in **each** app directory. Use the committed environment templates in [backend](../backend/.env.example) and [frontend](../frontend/.env.example).
2. Supply a private backend database URL and JWT secret and configure the exact frontend origin. Use `localhost` consistently for local browser and API addresses. Generate the Prisma client with `npm run prisma:generate` from `backend`. Before applying migrations, verify the intended database and follow the repository's approval rules.
3. Run `npm run dev` at the root. Default URLs are `http://localhost:3000` for the web app and `http://localhost:5000/api/v1` for the API. Check `/status` on the frontend or `GET /health` and `GET /db-health` under the API base.
4. Run `npm run seed:demo` from `backend` when you want the synthetic Retail and Clothing workspaces. It accepts only approved loopback database names and is safe to rerun. Sign in as `developer@caflow.example` using the password configured privately or generated in the ignored `backend/.env.demo`. For ordinary local signups, verification mail is captured in ignored `backend/.local-mail/` when capture is configured.
5. Try a synthetic walkthrough. Switch businesses, create a product with opening stock, post a purchase and sale, record partial payments, verify movement history and balances, then compare Overview with the underlying records.

| Check | Run from | Notes |
| --- | --- | --- |
| `npm run test:unit` | `backend` | HTTP behavior, validation, rate limits, errors and deployment/mail tests. |
| `npm run test:integration` | `backend` | Requires a privately supplied `TEST_DATABASE_URL` for dedicated `caflow_test`. The guarded suite exercises real database writes and cleans its synthetic fixtures. |
| `npm run build` | `backend` | Generates Prisma Client and compiles TypeScript. |
| `npx --no-install tsc --noEmit`, `npm run lint`, `npm run build` | `frontend` | Type, lint and build checks. Use a browser for UI changes. |
| `npm run test:e2e` | `frontend` | Requires both builds, Chrome, free local ports, and the dedicated test database. Use the documented `--catalogue` and `--transactions` options for focused journeys. |

If sign-in fails, check email verification, the API address, trusted origin and session response. For a missing workspace, confirm a valid membership and selected business. For missing financial values, confirm role, date range and whether the API flagged incomplete costing. Never reset a database to unblock a test. See [backend setup](../backend/README.md) and [frontend setup](../frontend/README.md) for the detailed environment and test prerequisites.

## 7. Staging, production and known limits

The staging design uses two Vercel projects in the same repository, with the browser calling a same-origin rewrite to Express. Neon provides PostgreSQL, Upstash provides TLS Redis, and Brevo is the HTTPS email option with SMTP supported separately. Hosted staging uses mock AI and synthetic data. Prisma runtime uses its pooled URL, while controlled migrations can use the separate direct URL. Builds and requests do not apply migrations.

The [deployment plan](DEPLOYMENT-PLAN.md) is the operator runbook. It covers protected projects, secrets, health checks, scheduled auth cleanup, backups, restoration, and release order. Before rollout, verify HTTPS cookies and trusted origins through rewrites, proxy/IP handling, Redis and SMTP or Brevo, Cron delivery, CSV time limits, database connectivity and encrypted restore. Track credential rotation confirmation, legacy account rollout, monitoring, AI privacy and professional GST review in [Tasks](TASKS.md). Auth cleanup only handles eligible temporary auth records. The application also tracks product images and ownership transfer as future work.

## 8. Handoff for another AI assistant

Copy this prompt into a new conversation and give the assistant access to the same checkout.

> You are working in the CAFlow repository. Read AGENTS.md and docs/MASTER-GUIDE.md first. Check Git status and HEAD, preserve existing local work, and identify which behavior is committed versus local. For my request, trace the frontend route and shared Axios call to the Express router, authorization and Zod validation. Inspect the relevant Prisma schema and migrations, domain service, and tests before editing. Preserve tenant scope, role restrictions, Decimal and historical snapshot semantics, and transactional writes. Never use real customer data or print credentials. Use only the configured disposable caflow_test database for integration writes. Verify the changed workflow and report checks run, limitations and any remaining work. My task is: <insert request>.

When handing the project off, include the commit or branch plus any authorized local changes separately, the task or milestone, and the verification results. Share this guide with the repo. Configure credentials independently through private channels.
