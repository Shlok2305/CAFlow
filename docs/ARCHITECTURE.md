# Architecture

Next.js frontend → Express REST API → Prisma ORM → PostgreSQL.

The frontend uses the App Router and a shared credentialed Axios client. Express mounts routes under /api/v1. Auth requests pass through independent IP limiters, Zod validation and the authentication service. Registration stores a bcrypt hash. Login returns a one-hour HS256 JWT in an HttpOnly, SameSite=Lax cookie with Secure enabled in production.

User and Business have a many-to-many relationship through BusinessMember. Each user/business pair is unique and carries an OWNER, ADMIN, EMPLOYEE or ACCOUNTANT role. Future business endpoints must verify membership and role for each selected business before reading or writing tenant data.

Future financial records require decimal-safe monetary types and auditable transactions. The planned AI assistant will use authorized read-only backend tools with the same tenant boundary.

## Authentication sessions

The additive 20261129000000_auth_sessions migration creates Session with a UUID-valued text key, user foreign key, creation, expiration and optional revocation timestamps. Indexes cover userId, expiresAt and revokedAt. User deletion or ID updates cascade to its sessions. The database stores session metadata only.

The API signs HS256 claims sub (user UUID), jti (session UUID), iat, exp, iss (caflow-api) and aud (caflow-web). The absolute window is one hour. Older cookies without session claims require login again. The host-only token cookie uses Path=/, HttpOnly, SameSite=Lax and Secure in production. Authentication checks the signature, required claims, ownership, expiration and revocation before returning user data.

| Route under /api/v1/auth | Contract |
|---|---|
| POST /register | Validates and creates an account, returns safe user fields with 201. Duplicate email returns 409. |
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

Membership middleware checks the authenticated user against the requested business. The database query repeats the membership and role constraints. Nonmembers receive 404 and members without the required permission receive 403. The profile accepts RETAIL or CLOTHING and optional email, phone, address and GST number. GST validation checks the format.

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

The API calculates totals using Decimal. Per line, it rounds quantity × unit price to two decimal places using half-up rounding, subtracts a fixed monetary discount, and rounds manual percentage tax on the discounted amount using the same rule. Document totals sum the rounded lines. These are internal invoices with manually entered tax information.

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

- Opening stock uses an explicit purchase cost when supplied. Posted purchases add line value after discounts and before manually entered tax. Managers can provide an incoming unit cost for manual additions. A manual addition without a cost uses the current average when available. A receipt with unknown cost leaves the combined value unknown until the variant is depleted.
- Sales, stock deductions and purchase cancellations remove units at the average immediately before the movement. Sales cancellation restores the original per-variant COGS, or unknown value if the original movement predates costing. It never updates the original COGS snapshot. Purchase cancellation reverses quantity at the current average. This keeps the surviving stock at its prevailing basis and can differ from the original purchase amount.
- Valuation and movement cost are stored at eight decimal places. Report amounts display two. Edits to catalogue purchase costs affect future inputs and do not revalue existing stock or historical sales. Estimated operating profit omits tax treatment, non-operating income, and separate write-off or reversal gains and losses.

`GET /api/v1/businesses/:businessId/reports/summary` is limited to owners, admins and accountants. Net revenue is posted sales after discounts and excluding collected sales tax. Gross profit subtracts COGS and estimated operating profit also subtracts recorded operating expenses. Profit figures are withheld if any posted sale in the report lacks a reliable snapshot. Inventory valuation is live, includes archived on-hand stock, and is withheld whenever positive on-hand stock is uncosted.

Transaction totals use document and expense dates. Payment flows use payment dates. Recorded net cash movement is customer payments received less supplier payments made and recorded expenses. It does not represent an account balance. Receivables and payables carry forward through the selected end date. Reports use current cancellation status and therefore do not reconstruct what was known on earlier dates.
