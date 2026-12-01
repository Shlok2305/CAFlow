# CAF-016B-4 — Comprehensive MVP audit

Date: 2026-12-01. Baseline: `5ab20c4`. Scope: repository architecture, configuration, schema and migrations, authentication and tenant boundaries, financial/GST/AI workflows, frontend, documentation, and current automated verification. This is a local predeployment audit, not a production certification. No schema, business logic, or deployment change was made.

## Overall assessment

The MVP has a coherent Next.js → versioned Express API → Prisma/PostgreSQL architecture. Business writes are scoped through memberships, with database uniqueness and transactional stock/payment controls. The existing guarded integration suite covers representative synthetic retail and clothing workflows, authorization, concurrency, financial reconciliation and cancellation. Production deployment remains blocked by infrastructure verification, credential rotation confirmation, account transition work and report scale limits below. No confirmed exploitable application vulnerability was reproduced in this audit; absence of a reproduced exploit does not prove security.

## Verification and evidence

| Check | Result |
|---|---|
| Git baseline | Clean `main`, synchronized with `origin/main` at `5ab20c4` before audit edits |
| Backend unit/integration | 12/12 and 35/35 passed; integration writes were confined to loopback `caflow_test` with the test harness guard |
| Backend build and Prisma validation | Passed; Prisma Client generated at 7.10.1; schema valid |
| Frontend typecheck, lint and production build | Passed; Next.js 16.4.6 generated 36 routes |
| npm advisories | Backend and frontend, full and `--omit=dev`: zero reported vulnerabilities on 2026-12-01 |
| Browser E2E suite | Attempted against guarded `caflow_test`, but stopped before any write because port 5000 was occupied by an existing service. The test harness refuses occupied ports. No result is claimed. |
| Redis behavior | No isolated local Redis instance was established for the audit; distributed limiting remains unverified. |
| Larger data benchmark | Not run. Existing synthetic fixtures are too small to represent production scale; no throughput or latency improvement is claimed. |

The 35 integration cases exercise registration, verification/reset, invitations, audit append-only rules, assistant tenant boundaries, GST snapshots, Decimal totals, weighted average costing, historical COGS, payments, posting/cancellation, numbering collisions, negative-stock and rollback prevention, cross-business access, session revocation and trusted origins. They are representative source-to-report checks, not exhaustive accounting or GST certification. No real Gemini provider call was made in this audit; the existing mock-provider integration passed.

## Findings, ordered by priority

### HIGH — Production dependencies and recovery remain unverified

**Affected:** `backend/src/security/production.ts`, `backend/src/modules/auth/mail.ts`, `backend/src/modules/auth/session.ts`, `backend/src/server.ts`, `backend/.env.example`, `docs/TASKS.md`.

**Evidence:** production startup requires Redis, SMTP, HTTPS frontend origin, database credentials and proxy hop count; the audit ran locally without a production proxy, shared Redis, SMTP delivery, backup restoration or monitoring. `TASKS.md` also records a previously exposed database password whose rotation needs human confirmation.

**Impact:** rollout could fail closed, use incorrect proxy/IP interpretation, lose recovery mail, or operate without verified restore capability. The old database credential must be assumed exposed until rotation is confirmed.

**Correction:** rotate and verify the database credential, provision production PostgreSQL/Redis/SMTP/HTTPS, test startup and shared limits across at least two API instances behind the actual proxy, and perform a backup/restore drill before public use.

### MEDIUM — Full financial trends have unbounded result size

**Affected:** `backend/src/modules/commerce/reports.routes.ts` (raw daily trend query and `groupTrends`).

**Evidence:** the full `/reports/summary` query groups every matching posted transaction date, returns all daily rows, then builds daily and monthly arrays in Node. The optional `from`/`to` range has no maximum span. The dashboard's separate two-aggregate endpoint avoids this path.

**Impact:** a large business or all-time request can increase query time, response size and browser chart work. No large-fixture latency was measured.

**Correction:** bound report ranges or paginate/truncate daily trends with an explicit completeness indicator; aggregate monthly periods in SQL and benchmark on a dedicated larger `caflow_test` fixture before setting limits. Preserve financial totals and date semantics.

### MEDIUM — GST register loads all matching documents and nested items

**Affected:** `backend/src/modules/compliance/compliance.routes.ts` (`findMany` for sales and purchases, `documentSelect`, `register`).

**Evidence:** both registers materialize full period document collections in one read transaction and summarize them in application memory. The period filters bound dates, but no row count/pagination bound applies to large filing periods.

**Impact:** high memory use and slow GST preparation for high-volume businesses, with large JSON/CSV exports. The current small integration fixtures do not measure this.

**Correction:** paginate register entries and use separate database aggregates for period summaries; give exports a bounded streaming path and explicit completeness metadata. Reconcile totals against the existing fixtures.

### MEDIUM — Historical top-product attribution uses current catalogue names

**Affected:** `backend/src/modules/commerce/reports.routes.ts` (top-products raw join), `backend/prisma/schema.prisma` (`SalesInvoiceItem.productName`).

**Evidence:** sale items preserve product-name snapshots, but the top-products query joins `Product` and selects `p.name`. Renaming a product changes the label displayed for older sales without rewriting the document snapshot.

**Impact:** performance reports can appear to attribute historical revenue to a new product label. Totals remain unchanged.

**Correction:** define an explicit grouping key and label policy. For historical reporting, derive display names from item snapshots or show both current and sold-as labels; add a rename regression test.

### MEDIUM — Account transition and enumeration work remain open

**Affected:** `backend/src/modules/auth`, `docs/TASKS.md`.

**Evidence:** existing accounts are not automatically email verified; older passwords could exceed bcrypt's 72-byte input limit; registration returns 409 for an existing address. These are tracked in `TASKS.md`. The current recovery/verification tests pass but do not resolve the transition for existing users.

**Impact:** users may be locked out during rollout, and registration reveals account existence.

**Correction:** establish a verified-user migration and assisted recovery plan, confirm notification delivery, review account enumeration policy, and test the transition with synthetic legacy accounts.

### LOW — Assistant conversation list has a fixed 100-entry cap without paging

**Affected:** `backend/src/modules/assistant/assistant.routes.ts`, `frontend/src/components/business/assistant/AssistantChat.tsx`.

**Evidence:** message history now pages at 40, while the conversation list uses `take: 100` with no next cursor. Older conversations become inaccessible through the UI after the cap.

**Impact:** long-lived users cannot browse their complete history. Tenant and user isolation remain enforced.

**Correction:** add list cursor pagination and a load-more control.

### LOW — Session cleanup and accessibility still need operational review

**Affected:** `backend/src/scripts/cleanupSessions.ts`, `frontend/src/components/ui/index.tsx`, `frontend/app/design.css`, `docs/TASKS.md`.

**Evidence:** session maintenance exists as a command but is not scheduled; sessions use a fixed one-hour lifetime. Keyboard focus, native dialogs, table scrolling and reduced motion were improved in CAF-016B-3, but this audit did not include assistive-technology testing or a formal WCAG assessment.

**Impact:** expired session rows can accumulate, and some accessibility issues may remain unnoticed.

**Correction:** schedule and observe safe session maintenance; decide idle-timeout policy; run keyboard/screen-reader testing on key workflows and correct measured failures.

## Security and architecture review

The backend validates external inputs with Zod, checks membership and role for scoped routes, protects browser writes with exact trusted origins, uses HttpOnly/SameSite cookies and production Secure cookies, applies Helmet and body limits, hashes account-action and invitation tokens, and writes audit records transactionally. PostgreSQL prevents application-level audit update/delete. The test suite verifies many of these boundaries. Production Redis is required rather than silently falling back to memory; provider-call quotas use a shared PostgreSQL counter. The Gemini path is guarded by nonproduction mode, explicit synthetic attestation, loopback `caflow_test` and a configured key. This audit did not demonstrate any path for confidential production data through the free-tier provider. An operator with control of the isolated test database and environment can deliberately opt in, so infrastructure isolation still matters.

The schema uses business-scoped uniqueness and indexes for major catalogue, document, payment and audit access paths. No new index is justified without a measured query plan. There is some repeated list/filter/error UI code and repeated sales/purchase reporting structure; this is maintainability debt, not a reason for broad refactoring during the audit. Product images, ownership transfer, automatic statutory reminders and official GST filing remain intentionally incomplete per the roadmap. Historic costing gaps are explicitly surfaced and profit withheld when sale costs are missing; GST calculations cover only documented domestic forward-charge scenarios, and potential ITC is not verified eligibility.

## Performance and frontend observations

The production frontend build succeeded. The largest emitted JavaScript chunks observed locally were 460,805, 243,458 and 218,938 bytes on disk; these are build artifact sizes, not measured per-route transfer sizes or compressed bytes. CAF-016B-3 browser checks measured product search requests falling from 8 to 1 and extra requests after adding a transaction line falling from 2 to 0. This audit did not repeat those browser measurements. Report and GST query cardinality are the concrete scale concerns above. Existing page loading/error/retry states, responsive table overflow, print styles and theme tokens were inspected; the occupied test port prevented a fresh end-to-end browser pass.

## Deployment checklist and next work

1. Resolve the HIGH production blocker: credential rotation confirmation, separate frontend/backend hosting, production PostgreSQL, Redis, SMTP, domain/HTTPS and actual proxy topology. Populate and validate environment variables from the example templates; keep secrets in the host secret store.
2. Add automated database backups, test restore into an isolated target, set retention and access controls, and document recovery ownership.
3. Add CI for clean install, Prisma validation, backend unit/integration against disposable PostgreSQL, frontend typecheck/lint/build, advisory checks and guarded browser smoke. Plan additive migration rollout and rollback/restore procedures.
4. Add operational logging/metrics/alerts for HTTP failures, Redis, SMTP, database health, job failures and backup status; schedule session cleanup.
5. Address the two unbounded report paths and historical top-product labeling with focused regression tests and larger synthetic benchmarks.
6. Finish account verification/recovery transition. Have an Indian GST professional review supported tax scenarios, invoice language and filing preparation before external use. Resolve AI provider privacy/data-use terms before allowing confidential data; keep mock mode or the synthetic guard meanwhile.
7. Run the browser E2E suite on free local ports, then review mobile, dark mode, screen readers, printing and exports with representative synthetic records.

**Disposition:** MVP functionality is substantially implemented and automated checks pass, but CAFlow is **not production ready** until the deployment and transition blockers are closed and verified.

## CAF-016B-5 remediation status (2026-12-01)

| Finding | Status and evidence |
|---|---|
| HIGH production dependencies and recovery | **Open.** Credential rotation, production PostgreSQL/Redis/SMTP/HTTPS, backups and monitoring need actual infrastructure and human confirmation. Docker CLI exists locally but its daemon is unavailable, so Redis distribution was not tested. |
| MEDIUM financial trends | **Mitigated.** Periods over 367 calendar days are rejected explicitly; unfiltered requests return at most 367 daily periods or an error, never partial totals. The SQL caps daily rows at 368 to detect overflow. Longer-range reports need a redesigned aggregate and export path. |
| MEDIUM GST register | **Mitigated.** Periods over 367 days and more than 2,000 sales or purchase documents are rejected explicitly. The query reads at most 2,001 per side to detect overflow. Within limits, totals and exports remain complete. A separate aggregate plus paginated/streamed register is still needed for high-volume businesses. |
| MEDIUM historical top-product labels | **Resolved.** The performance query groups by immutable `SalesInvoiceItem.productName` snapshots; a rename regression test preserves old labels. |
| MEDIUM account transition and enumeration | **Partially resolved.** [ACCOUNT-TRANSITION.md](ACCOUNT-TRANSITION.md) gives a safe resend, reset and assisted-recovery process without trusting unverified accounts. Actual user notification, SMTP verification, mailbox ownership review and registration-enumeration policy remain open. |
| LOW assistant list cap | **Resolved.** Conversation lists page 50 records with an authorized cursor and a load-more control; older records remain reachable. |
| LOW session cleanup and accessibility | **Open operational review.** Cleanup command exists but requires a scheduled host job. Fixed one-hour expiry and assistive-technology review require deployment/product decisions. |

Targeted verification: backend integration 35/35 passed after the financial rename and range checks. The isolated browser harness used ports 5100/3100, local capture mail and `caflow_test`: full auth/workspace journey, catalogue/stock journey and purchase/sale/cancellation journey passed. The old browser harness had stale selectors and assumed unverified registration went straight to login; those assertions were updated. Its synthetic business fixtures remain in `caflow_test` because append-only audit foreign keys prohibit deleting their businesses. No unrelated development records were touched.

Local query microbenchmarks used rolled-back synthetic fixtures in `caflow_test` (PostgreSQL execution plus client fetch, single runs; not production latency): 12,000 posted sales across 1,460 days yielded 1,460 trend rows in 38.7 ms with the old query and 368 rows in 16.2 ms with the bounded query, after which the API rejects overflow. A 6,000-sale GST-shaped fixture yielded 6,000 document rows in 22.9 ms before bounding and 2,001 rows in 10.6 ms after bounding, after which the API rejects overflow. These bounds reduce materialized rows but do **not** complete high-volume reporting; no financial totals are silently truncated.

## CAF-016B-6 reliability follow-up

Financial daily trends now have an authorized `trends.csv` stream that aggregates in PostgreSQL and fetches at most 250 daily rows per batch. GST register CSV downloads fetch at most 200 documents with their items per batch and preserve each document's snapshot, review flags and Decimal component amounts. Both exports use repeatable-read transactions and neutralize CSV formula prefixes. This removes the on-screen 2,000-document cap from **downloads**, while the interactive GST report still has its explicit safety bound. The long-range financial download exports daily flows, not an unsupported all-time profit statement. A high-volume interactive GST summary and arbitrary long-range profit report remain pending; no partial totals are displayed as complete.

Registration now returns the same status, message and absence of account data for new and existing addresses. The public response no longer directly reveals account existence. Remaining timing and mailbox side channels need deployment review. [ACCOUNT-TRANSITION.md](ACCOUNT-TRANSITION.md) retains the verified-mailbox path for existing users; no account was auto-verified.

`npm run auth:cleanup` removes expired/revoked sessions, expired account-action tokens and expired invitations in a transaction protected by a PostgreSQL advisory lock. It is safe to repeat and does not touch active sessions, financial records or audit logs. Production scheduling and monitoring still require the hosting environment. Shared auth form errors are associated with the form for assistive technology; focused keyboard/screen-reader checks remain advisable before public use, without a WCAG certification claim.

External blockers remain: human confirmation of prior database credential rotation; production PostgreSQL, Redis, SMTP, HTTPS/proxy, backup restoration and monitoring; assisted account rollout; AI provider privacy review; and professional GST review.

Verification for CAF-016B-6: backend unit 12/12 and integration 37/37 passed against guarded `caflow_test`; backend and frontend builds, frontend typecheck and lint passed. Integration checks compare generic registration responses, exercise authorized CSV output and denied roles, verify idempotent maintenance, and stream a 2,001-document synthetic GST register while the interactive endpoint rejects it without partial totals. The isolated full browser journey passed registration, email verification, business setup and switching, settings, session recovery and mobile layout. Production Redis/SMTP/proxy and formal assistive-technology testing remain outside local verification.
