# Open work

CAF-016B-4 audit: see [AUDIT-REPORT.md](AUDIT-REPORT.md). Prioritize verified production infrastructure and database credential rotation, account verification transition, bounded financial/GST reporting, and historical top-product labels. The guarded browser E2E suite could not start because port 5000 was occupied; rerun it on free ports. Distributed Redis behavior, larger synthetic benchmarks, backup restoration, provider privacy and professional GST review remain unverified. Do not declare production readiness.

- Obtain human confirmation of rotation for the previously exposed database password.
- Password recovery and email verification are implemented in CAF-016A-2. Before public rollout, notify existing users to verify their addresses and provide assisted recovery for accounts that cannot receive mail. Older registration accepted up to 100 characters; bcrypt discarded bytes after byte 72, and the stored hash cannot identify affected accounts. This includes passwords with fewer than 72 characters when UTF-8 exceeds the byte limit. Do not silently truncate login input or reset accounts in bulk.
- Review the registration 409 response alongside email verification. It currently reveals that an address is registered. Dummy bcrypt comparison reduces the login timing difference but does not guarantee identical end-to-end latency.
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
