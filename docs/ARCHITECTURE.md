# Architecture

Next.js frontend → Express REST API → Prisma ORM → PostgreSQL.

Vercel staging keeps two projects in the same repository. The frontend rewrites same-origin `/api/v1` calls to the separately deployed Express function. The recognized `backend/src/server.ts` entry exports the app for Vercel, connects Redis before building rate limiters, reuses Prisma/Redis per warm instance, and retains the local port listener outside Vercel. Every production API response is private and uncached. `DATABASE_URL` is a pooled Neon runtime URL; `DIRECT_DATABASE_URL` overrides the Prisma CLI datasource when supplied to the controlled migration runner. A bearer-secret Vercel Cron route uses the existing advisory-lock auth cleanup. Both projects need Vercel Authentication deployment protection. See [DEPLOYMENT-PLAN.md](DEPLOYMENT-PLAN.md).

Security operations use a generated request ID, Helmet headers and a 128 KB JSON body limit. Production startup validates HTTPS frontend origin, SMTP or Brevo HTTPS transport, database credentials, trusted proxy hop count and Redis connectivity before accepting traffic. Authentication, account recovery, invitations and assistant requests use Redis-backed shared IP limits in production; local development retains memory limits. Gemini provider-call quotas remain in PostgreSQL and are shared across instances. The audit service writes business-scoped, safe action metadata inside important mutation transactions. PostgreSQL rejects updates and deletes on AuditLog. Owners and admins may search paginated activity in settings. Audit records retain actor IDs and request IDs; they do not include request bodies or credentials.

Authentication requires verified email for login and every protected API request. Registration and recovery issue 32-byte random tokens, store only SHA-256 hashes, revoke superseded tokens and consume them under a user-row lock. Verification expires after 24 hours and password reset after 15 minutes. Password resets and authenticated changes revoke all sessions in the same transaction as the password update; login locks the same user row before validating credentials and issuing a session. Mail links derive from the configured trusted frontend origin and place tokens in URL fragments. Development captures mail only in an ignored local directory; production requires configured SMTP or Brevo HTTPS delivery. Existing accounts remain unverified until they complete verification, while the guarded synthetic demo seed verifies its own account.

The frontend uses the App Router and a shared credentialed Axios client. Express mounts routes under /api/v1. Auth requests pass through independent IP limiters, Zod validation and the authentication service. Registration stores a bcrypt hash. Login returns a one-hour HS256 JWT in an HttpOnly, SameSite=Lax cookie with Secure enabled in production.

The frontend's visual foundation is documented in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md). Semantic Tailwind 4 and CSS variables drive light/dark colours and shared controls. The workspace shell owns navigation, business switching and responsive layout; dashboard cards continue to render authorized backend data without new calculations.

User and Business have a many-to-many relationship through BusinessMember. Each user/business pair is unique and carries an OWNER, ADMIN, EMPLOYEE or ACCOUNTANT role. Future business endpoints must verify membership and role for each selected business before reading or writing tenant data.

Future financial records require decimal-safe monetary types and auditable transactions. The AI assistant uses authorized read-only backend tools with the same tenant boundary.

## Authentication sessions

The additive 20261129000000_auth_sessions migration creates Session with a UUID-valued text key, user foreign key, creation, expiration and optional revocation timestamps. Indexes cover userId, expiresAt and revokedAt. User deletion or ID updates cascade to its sessions. The database stores session metadata only.

The API signs HS256 claims sub (user UUID), jti (session UUID), iat, exp, iss (caflow-api) and aud (caflow-web). The absolute window is one hour. Older cookies without session claims require login again. The host-only token cookie uses Path=/, HttpOnly, SameSite=Lax and Secure in production. Authentication checks the signature, required claims, ownership, expiration and revocation before returning user data.

| Route under /api/v1/auth | Contract |
|---|---|
| POST /register | Validates input and returns the same generic 201 response for new and existing addresses, with no account data. New accounts receive a verification email. |
| POST /login | Creates a session, issues its cookie, returns safe user fields. Invalid credentials return 401. |
| GET /me | Returns id, name, email and createdAt for a valid session, or 401. Responses use no-store. |
| POST /logout | Revokes the presented session and clears its cookie. Repeated logout succeeds. A database failure is an error. |

Configure the exact frontend origin in FRONTEND_URL and API base in NEXT_PUBLIC_API_URL. State-changing browser requests require matching Origin, or an absolute Referer with that origin when Origin is absent. OPTIONS preflights and public health reads remain available. Use HTTPS and same-site frontend/API hosts in production. Review reverse-proxy trust and distributed rate limiting for the actual topology.

## Business workspaces

All business routes require an active session. Writes also require the trusted browser origin. Creating a business writes its profile and the authenticated user's OWNER membership in one transaction.

| Route under /api/v1/businesses | Access |
|---|---|
| POST / | Any authenticated user |
| GET / | Businesses and roles for the authenticated user |
| GET /:businessId | Any member of the requested business |
| PATCH /:businessId | OWNER or ADMIN of the requested business |
| GET /:businessId/members | OWNER or ADMIN of the requested business |

Membership middleware checks the authenticated user against the requested business. The database query repeats the membership and role constraints. Nonmembers receive 404 and members without the required permission receive 403. The profile accepts RETAIL or CLOTHING, optional contact details and a GST registration profile.

Team invitations are business scoped and unique per normalized email. Seven-day random invitation tokens are stored only as SHA-256 hashes; resend replaces the token, and acceptance locks the invitation row and atomically creates the membership. Acceptance requires a signed-in, email-verified user whose email matches the invitation. The inviter must still have authority at acceptance. OWNER can manage ADMIN, EMPLOYEE and ACCOUNTANT; ADMIN can manage EMPLOYEE and ACCOUNTANT. Neither role can alter an OWNER or itself, and ownership transfer is unsupported. Membership checks query the database on every protected request, so removals and role changes apply on the next request.

The dashboard, onboarding and settings share a workspace layout. On entry the business provider fetches the user's authorized memberships. A saved business ID is applied only if it appears in that response. Empty membership lists lead to onboarding. Business settings request the selected profile from the API.

## Catalogue and inventory

Category, Product, ProductVariant and StockMovement belong to a business. Composite foreign keys enforce tenant consistency between related records. Products start with at least one variant. Retail starts with a default variant and clothing supports distinct normalized size and colour combinations. A SKU is unique within its business across products.

| Routes under /api/v1/businesses/:businessId | Operations |
|---|---|
| /categories and /categories/:categoryId | List, create, edit and archive categories |
| /products and /products/:productId | List, create, read, edit and archive products |
| /products/:productId/variants and /products/:productId/variants/:variantId | Create and edit variants |
| /inventory, /inventory/summary | View current stock, low-stock variants and dashboard totals |
| /inventory/movements | View history and record stock-in, stock-out or a signed adjustment |

All four membership roles can read. OWNER, ADMIN and EMPLOYEE can manage the catalogue and record stock. ACCOUNTANT is read-only. OWNER and ADMIN can edit purchase costs, and ACCOUNTANT can read them. Money supports two decimal places and quantities support three. Both use PostgreSQL Decimal and travel as decimal strings in API responses. The frontend formats selling prices and available purchase costs in INR.

Positive opening stock is recorded in the same transaction as product or variant creation. The inventory service accepts a caller's Prisma transaction and records every stock delta and resulting balance together. A conditional stock update prevents concurrent deductions from taking the same balance below zero. Profile updates have no stock field. Movement types for purchases, sales and returns are reserved. History preserves movement order and recorded balances when a product is archived.

The workspace routes /products and /inventory expose catalogue, category and inventory workflows. Lists are paginated and scoped to the selected business. Dashboard totals use the same inventory API and refresh when the selected business changes.

## Contacts and transaction documents

Customers and suppliers are business-scoped records. Archival preserves existing document references. Purchases require a supplier and sales can use a customer or record a walk-in. Product and contact snapshots preserve the document display when catalogue or contact details change.

| Routes under /api/v1/businesses/:businessId | Operations |
|---|---|
| /customers, /suppliers | Search and paginate lists, create, retrieve, edit and archive |
| /purchases, /sales | Search and paginate documents, create, retrieve and edit drafts |
| /purchases/:id/post, /sales/:id/post | Post a draft and record stock movements |
| /purchases/:id/cancel, /sales/:id/cancel | Cancel a draft or reverse a posted document |
| /transactions/summary | Totals for posted documents. Purchase totals require financial access |

The API calculates totals using Decimal. Per line, it rounds quantity × unit price to two decimal places using half-up rounding and subtracts a fixed monetary discount. It then calculates manual tax or the applicable GST components on the discounted amount. Document totals sum the rounded lines. See GST and compliance assistance below for the supported scenarios and snapshot rules.

Document numbers are unique per business and document type. The API accepts a custom number or generates one with a PUR or INV prefix. Posting and cancellation claim the expected status and apply stock changes in the same transaction as the movement records. Failed updates roll back the entire document transition. Cancellation reverses a posted document and preserves its snapshots. Stock history records the document number and ID on each corresponding movement.

Owners and admins manage both contact types and both document types. Employees manage customers and can create and post sales. Accountants can read authorized financial records. Only owners and admins can cancel documents. Purchase costs and purchase documents are restricted to owners, admins and accountants. The dashboard fetches authorized posted totals for the selected business and excludes drafts and cancelled documents.

## Expenses

The tenant's `GET /expenses` search and date range return paginated records and a filtered active total. `GET /expenses/summary` supplies the dashboard total. Both routes sit under `/api/v1/businesses/:businessId` and permit owners, admins and accountants. Owners and admins also create via `POST /expenses`, edit via `PATCH /expenses/:expenseId`, and cancel via `POST /expenses/:expenseId/cancel`.

Amounts use positive two-decimal strings in the API and PostgreSQL Decimal in storage. Dates are calendar dates. The API sets the creator from the authenticated session. Cancellation preserves the row, prevents later edits, and excludes the amount from totals. Recorded payment methods describe expenses.

## Customer payments

Under `/api/v1/businesses/:businessId`, `GET /sales/:id/payments` returns history, net paid, outstanding, and derived payment status. `POST /sales/:id/payments` records a positive Decimal amount against a posted invoice. Send a stable UUID `requestId` when retrying the same submission. The invoice-scoped uniqueness constraint and matching-payload check make retries idempotent. `POST /sales/:id/payments/:paymentId/cancel` retains the original receipt and excludes it from active totals.

Payment writes lock the invoice row before checking the balance. Invoice cancellation acquires the same row lock and rejects invoices with active payments. Owners, admins and employees can record payments. Owners and admins can cancel them. Accountants can read the history and balances.

`GET /customers/:id/balance` and `GET /customer-balances/summary` total posted invoices linked to customers, less active payments. Walk-in invoices support payments in their own invoice history.

## Supplier payments

`GET /purchases/:id/payments`, `POST /purchases/:id/payments`, and `POST /purchases/:id/payments/:paymentId/cancel` mirror invoice settlement rules. Posted purchases accept partial or full payments. Owners and admins record and cancel payments, accountants have read-only access, and employees have no access. Purchase cancellation holds the purchase row lock and rejects documents with active payments.

`GET /suppliers/:id/balance` and `GET /supplier-balances/summary` show posted purchase totals less active payments. Both exclude drafts, cancelled purchases and cancelled payments. Payment records describe money already transferred.

## Inventory costing and financial reports

Inventory costing starts with the additive costing migration. Existing positive stock has unknown value until it is depleted. An empty variant has zero inventory value. For known stock, the moving weighted average is inventory value divided by on-hand quantity. The ledger records each movement's cost and post-movement value. Posted sales keep a COGS snapshot in the same transaction as their stock deductions.

- Opening stock uses an explicit purchase cost when supplied. Posted purchases add line value after discounts and before tax. Managers can provide an incoming unit cost for manual additions. A manual addition without a cost uses the current average when available. A receipt with unknown cost leaves the combined value unknown until the variant is depleted.
- Sales, stock deductions and purchase cancellations remove units at the average immediately before the movement. Sales cancellation restores the original per-variant COGS, or unknown value if the original movement predates costing. It never updates the original COGS snapshot. Purchase cancellation reverses quantity at the current average. This keeps the surviving stock at its prevailing basis and can differ from the original purchase amount.
- Valuation and movement cost are stored at eight decimal places. Report amounts display two. Edits to catalogue purchase costs affect future inputs and do not revalue existing stock or historical sales. Estimated operating profit omits tax treatment, non-operating income, and separate write-off or reversal gains and losses.

`GET /api/v1/businesses/:businessId/reports/summary` is limited to owners, admins and accountants. Net revenue is posted sales after discounts and excluding collected sales tax. Gross profit subtracts COGS and estimated operating profit also subtracts recorded operating expenses. Profit figures are withheld if any posted sale in the report lacks a reliable snapshot. Inventory valuation is live, includes archived on-hand stock, and is withheld whenever positive on-hand stock is uncosted.

The dashboard uses `GET /api/v1/businesses/:businessId/reports/dashboard` for its monthly net revenue, gross profit and current inventory value. This authorized read runs only the sales and valuation aggregates in one repeatable-read snapshot and applies the same incomplete-cost rules as the full report. The detailed report retains its existing contract and calculations; the frontend loads its chart code separately.

For larger periods, authorized `reports/trends.csv` groups posted sales and purchases by day in PostgreSQL and streams 250 day batches from a repeatable-read snapshot. The GST `compliance/register.csv` export processes 200 documents and their items per batch in a repeatable-read snapshot and streams safe CSV cells. These export routes do not load entire histories into Node memory. On-screen reports retain explicit 367-day and 2,000-document limits; they fail rather than truncate. Existing document indexes cover business/status/date/id ordering, so no speculative index was added.

Transaction totals use document and expense dates. Payment flows use payment dates. Recorded net cash movement is customer payments received less supplier payments made and recorded expenses. It does not represent an account balance. Receivables and payables carry forward through the selected end date. Reports use current cancellation status and therefore do not reconstruct what was known on earlier dates.

## GST and compliance assistance

GST profile fields are self-reported. GSTIN and state checks validate format and consistency. The configured registration scheme and filing frequency describe the business. [GST registration rules](https://cbic-gst.gov.in/gst-registration-rules.html) · [Tax invoice fields](https://cbic-gst.gov.in/gst-invoice-rules.html)

The supported calculation scenario is ordinary domestic forward-charge goods for a regular taxpayer. It requires the supplier's location and an explicitly determined place of supply. Where a recipient GSTIN is supplied, this workflow requires its state to match the place of supply. Same-state supplies split GST into CGST and SGST or UTGST as applicable. Different locations use IGST. HSN and rates come from configured or explicitly supplied values. Special schemes, reverse charge, SEZ, exports, exemptions and other exceptional supplies require professional review. [IGST Act sections 7–10](https://cbic-gst.gov.in/hindi/IGST-bill-e.html) · [CBIC sectoral FAQs](https://cbic-gst.gov.in/sectoral-faq.html)

Transaction tax snapshots preserve the applied inputs and component amounts. Each component is rounded half-up to paise on each discounted line. The document sums the rounded components. Historical manual tax remains recorded with incomplete GST classification. Register and return preparation summaries distinguish recorded purchase tax from potentially creditable tax. Review invoice evidence, statutory eligibility and GSTR-2B before claiming ITC. Indicative output tax excludes any assumed credit offset. [GSTR-1 preparation](https://tutorial.gst.gov.in/userguide/returns/Creation_of_Outward_Supplies_Return_in_GSTR-1.htm) · [GSTR-3B preparation](https://tutorial.gst.gov.in/userguide/returns/Create_and_Submit_GSTR3B.htm) · [GSTR-2B guidance](https://tutorial.gst.gov.in/userguide/returns/FAQ_gstr2b.htm)

`GET /api/v1/businesses/:businessId/compliance/report` serves the registers and preparation summaries for date ranges or calendar months and quarters. Owners, admins and accountants can read the report and manage review tasks at `/api/v1/businesses/:businessId/compliance/tasks`. Owners and admins manage the GST profile and manual reminders. Overdue status derives from the due date in India and completion state. Check applicability and current notifications before recording a statutory deadline. [GST Portal](https://www.gst.gov.in/) · [CBIC GST](https://cbic-gst.gov.in/) · [GST Portal guides](https://tutorial.gst.gov.in/)

## Business assistant

`/api/v1/businesses/:businessId/assistant/conversations` stores user- and business-scoped conversations. Owners, admins and accountants can query authorized read-only tools. Each tool checks membership again and supplies a period, source and limitations. The model never selects a business ID or runs SQL. Assistant answers depend on existing record completeness. Conversation detail returns the latest 40 messages in display order and a `nextCursor` for older pages; cursors must belong to the same authorized conversation. Provider context remains independently limited by `AI_MAX_HISTORY_MESSAGES`.

The backend defaults to the deterministic mock provider. The official `@google/genai` SDK uses `gemini-3.5-flash-lite` with manually executed function calls and at most three tool rounds. A database-backed shared counter reserves one call for each provider request, including follow-up rounds, with default limits of 10 per minute and 400 per rolling 24 hours. Quota errors return HTTP 429. Real Gemini calls require a verified synthetic `caflow_test` database on loopback, development mode, an API key and `AI_SYNTHETIC_DATA_VERIFIED=true`. Free-tier prompts may be used to improve Google products, so confidential data requires provider-terms review before use. [Gemini model and function support](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Function calling](https://aistudio.google.com/docs/function-calling) · [Pricing and data use](https://ai.google.dev/gemini-api/docs/pricing)
