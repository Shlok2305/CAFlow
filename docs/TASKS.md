# Open work

CAF-016C-2: Vercel staging configuration is implemented locally: Express function export, fail-closed reusable Redis startup, pooled Prisma runtime/direct migration URLs, same-origin uncached rewrite, Brevo HTTPS mail, protected daily cleanup route, PR/main checks and manual staging migration workflow. Guarded backend integration and local rewrite browser checks passed. Before staging, provision accounts, enable Vercel Authentication on both projects, verify protected cross-project rewrites and Cron, measure proxy hops, function bundle/runtime and large CSV exports, configure ordered promotion, and test Neon/Upstash/Brevo connectivity and encrypted backup restore. The local demo seed remains hosted-disabled and free-tier Gemini remains mock-only. Commercial production blockers, credential rotation, account rollout, AI privacy and professional GST review remain pending.

CAF-016C-1: [DEPLOYMENT-PLAN.md](DEPLOYMENT-PLAN.md) records the non-commercial, synthetic-only two-project Vercel architecture, provider limits and deployment sequence. The plan does not authorize real customer data or relax the local-only demo seed and Gemini guards.

CAF-016B-6: generic registration responses, streaming financial/GST CSV exports, authentication maintenance and focused form error associations are implemented and verified locally. Schedule `npm run auth:cleanup` in production and monitor its results. High-volume interactive GST summaries and arbitrary long-range profit reports still need a scalable exact summary path; CSV downloads cover the corresponding full daily trends and registers. Continue to verify credential rotation, production infrastructure, backup restore, account rollout, AI privacy and GST professional review.

CAF-016B-4 audit: see [AUDIT-REPORT.md](AUDIT-REPORT.md). Prioritize verified production infrastructure and database credential rotation, account verification transition, bounded financial/GST reporting, and historical top-product labels. The guarded browser E2E suite could not start because port 5000 was occupied; rerun it on free ports. Distributed Redis behavior, larger synthetic benchmarks, backup restoration, provider privacy and professional GST review remain unverified. Do not declare production readiness.

CAF-016B-5 remediation: historical top-product labeling and assistant conversation paging are resolved; guarded browser journeys pass on isolated ports. Financial and GST report sizes now fail explicitly above supported bounds, with no partial totals. Build a scalable aggregate/paginated/streamed report path before high-volume rollout. Follow [ACCOUNT-TRANSITION.md](ACCOUNT-TRANSITION.md) for legacy verification and assisted recovery; registration enumeration remains open. Production infrastructure, credential rotation confirmation, scheduled session cleanup, accessibility review, AI data privacy and GST professional review remain pending. The Docker daemon was unavailable for Redis testing.

- Obtain human confirmation of rotation for the previously exposed database password.
- Password recovery and email verification are implemented in CAF-016A-2. Before public rollout, notify existing users to verify their addresses and provide assisted recovery for accounts that cannot receive mail. Older registration accepted up to 100 characters; bcrypt discarded bytes after byte 72, and the stored hash cannot identify affected accounts. This includes passwords with fewer than 72 characters when UTF-8 exceeds the byte limit. Do not silently truncate login input or reset accounts in bulk.
- Registration responses are generic as of CAF-016B-6. Review timing and account-targeted abuse under production traffic; dummy bcrypt comparison reduces login timing differences but cannot guarantee identical end-to-end latency.
- Verify the configured reverse proxy hop count and shared Redis rate-limit store in deployment. Local memory counters still reset on restart; distributed or account-targeted attempts can span multiple client IPs.
- CAF-016A-4 adds Redis-backed production rate limiting, request IDs, audit logging and startup validation. Provision and verify production Redis, SMTP, HTTPS proxy and database connectivity before deployment. Review account-targeted rate limiting and audit coverage for future mutation routes.
- Review an idle timeout before public deployment. Current sessions expire one hour after issuance, regardless of activity. Schedule explicit session maintenance, assess deployment advisories, and provide verified recovery before rollout.

Business onboarding, catalogue, inventory, contacts, purchases, sales, expenses, payments, financial reporting and GST assistance are implemented. Review legacy inventory costing before relying on profit or valuation figures. Cash reports show recorded movement separately from account balances. Review legacy or out-of-scope GST records and reconcile potential ITC with supporting evidence before filing. Compliance reminders are manual. The read-only AI assistant defaults to mock mode, with Gemini restricted to verified synthetic local test data. CAF-016A-3 adds email invitations and team management. Product images and ownership transfer remain future work.

CAF-016B-1 establishes the shared light/dark design tokens, reusable UI primitives, a responsive application shell, refreshed public/auth pages and a clearer real-data overview. CAF-016B-2 applies this foundation to catalogue, inventory, contacts, transactions, payments, expenses, financial reports, GST, compliance, assistant and settings. It adds a desktop transaction entry summary, consistent status and resource states, an assistant conversation layout with source chips, settings section navigation and print refinements. The comprehensive application audit remains planned for CAF-016B-4.

CAF-016B-3 reduces search request bursts and repeated transaction variant lookups, gives dashboard financial cards a two-aggregate read, defers chart code, pages recent assistant history, and adds immediate session rechecks after protected API 401s. Keyboard focus, responsive tables and dialogs, reduced motion, error associations and duplicate financial submission guards were checked locally. No schema or index change was needed; existing tenant/date and conversation indexes cover the targeted reads. Review all-time trend volume and broader performance under production-scale data during CAF-016B-4.

CAF-015C adds the repeatable `backend` demo seed and confirms Gemini 3.5 Flash-Lite function calling on synthetic `caflow_test` data. Financial, inventory, compliance, multi-turn, source and period, quota rejection, and tenant-boundary checks passed. Keep the synthetic-data attestation scoped to the verified test process. The development demo uses mock AI and unregistered businesses.

## Dependency advisories

CAF-016A-1 resolves the recorded dependency advisories. Backend and frontend audits now report zero vulnerabilities. Keep the narrow transitive overrides until upstream packages consume patched releases directly.

The fixes and original affected versions were:

- Backend: Prisma CLI, Client and PostgreSQL adapter remain aligned at 7.10.1. Prisma's `@prisma/config` pins vulnerable `effect` 3.20.0; a scoped override installs patched 3.22.1 for GHSA-7589-6fvf-x4pw (affected through 3.22.0). Build and client generation passed. Review the override when Prisma publishes a release with a patched pin.
- Frontend: Next.js and `eslint-config-next` advanced from 16.4.3 to 16.4.6. This clears the seven recorded Next.js advisories affecting releases through 16.4.4: GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-pc58-hwjq-p385, GHSA-rhh4-g77r-r9qj, GHSA-vvgp-ww4w-46vf, GHSA-7qx7-33qx-rqx2 and GHSA-f3mh-rxg3-f5g2.
- Frontend ESLint pulled vulnerable `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m); its override now installs patched 7.1.2. The backend retains the same override for Prisma tooling.
- Fixed the development-only path eslint-config-next → typescript-eslint 8.72.1 → typescript-estree → minimatch 10.2.6 (GHSA-g3hv-75wg-m249, affected versions 7.0.0 through 11.0.0). Updating typescript-eslint within its existing range to 8.74.0 removed the related entries from the full audit.

- UI refresh: monochrome shared theme, Geist typography, expanded responsive homepage and reusable keyboard-operated dropdowns implemented. Frontend typecheck, lint, build and focused browser checks completed; full authenticated module walkthrough remains outside this visual pass.

- [x] Sidebar workspace dropdown and Add business, bottom account settings/logout menu, quiet theme-only desktop header, mobile drawer dropdown support, and homepage layout refinement. Frontend typecheck, lint and build passed; focused synthetic browser navigation checks passed.

- [x] Compact functional-page grids, cards, tables, filters and forms; consistent input/button styling and accessible mobile sizing. Verified frontend typecheck, lint/build and representative responsive browser layouts.

- [x] Overview hierarchy: featured financial summary, inventory ledger, transaction totals, balances and action rail; preserved role visibility and existing data sources.

- [x] Refined overview density following visual feedback: equal summary cells, smaller typography, tighter panels and compact shortcuts.

- [x] Removed diagonal arrow decorations and applied grey-led light/dark theme surfaces, preserving navigation and semantic status colours.

- [x] Standardized field-panel grids, text inputs and custom dropdowns across shared workspace/auth/dialog styles; verified alignment, both themes and responsive layouts.

- [x] Highlighted authorized AI entry points in sidebar and overview; switched light mode to an off-white base. Verified desktop/mobile layout and employee visibility.

- [x] Applied Neo-Swiss grid alignment and visible dividers to shared filters, tables, financial summaries, overview and homepage capability panels.

- [x] Refined desktop sidebar and mobile drawer to the supplied text-led menu reference; retained AI discovery, business selection and account actions.

- [x] Flush square sidebar with desktop icon-only collapse/expand and accessible navigation labels; verified desktop and mobile controls.

- [x] Applied the latest minimal typography-led sidebar reference while retaining desktop collapse and mobile navigation.

- [x] Added themed accessible labels for collapsed sidebar controls and navigation icons.

- [x] PeakDrip-inspired editorial homepage and authenticated logo destination; verified frontend checks, responsive rendering and signed-in navigation.

- [x] Simplified overview summary header and replaced sidebar toggle icons with close/menu states.

- [x] Removed decorative horizontal divider lines across workspace and homepage; verified computed border widths in browser.
