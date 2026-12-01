# Open work

- Obtain human confirmation of rotation for the previously exposed database password.
- Before rolling out the 72-byte login limit, provide an ownership-verified password reset or assisted recovery process and notify users. Older registration accepted up to 100 characters. bcrypt discarded bytes after byte 72, and the stored hash cannot identify affected accounts. This includes passwords with fewer than 72 characters when UTF-8 encoding exceeds the byte limit. Do not silently truncate login input or reset accounts in bulk.
- Review the registration 409 response alongside email verification. It currently reveals that an address is registered. Dummy bcrypt comparison reduces the login timing difference but does not guarantee identical end-to-end latency.
- Review proxy trust and shared rate-limit storage before multi-instance deployment. Current counters reset on restart, and distributed or account-targeted attempts can span multiple client IPs.
- Review an idle timeout before public deployment. Current sessions expire one hour after issuance, regardless of activity. Schedule explicit session maintenance, assess deployment advisories, and provide verified recovery before rollout.

Business onboarding, catalogue, inventory, contacts, purchases, sales, expenses, payments, financial reporting and GST assistance are implemented. Review legacy inventory costing before relying on profit or valuation figures. Cash reports show recorded movement separately from account balances. Review legacy or out-of-scope GST records and reconcile potential ITC with supporting evidence before filing. Compliance reminders are manual. The read-only AI assistant defaults to mock mode, with Gemini restricted to verified synthetic local test data. Product images, invitations, ownership transfer and member management remain future work.

CAF-015C adds the repeatable `backend` demo seed and confirms Gemini 3.5 Flash-Lite function calling on synthetic `caflow_test` data. Financial, inventory, compliance, multi-turn, source and period, quota rejection, and tenant-boundary checks passed. Keep the synthetic-data attestation scoped to the verified test process. The development demo uses mock AI and unregistered businesses.

## Dependency advisories

The CAF-015 SDK install exposed a critical Windows command-injection advisory in Prisma's transitive `cross-spawn` 7.0.6. A package override now resolves it to 7.1.2. The remaining production-only audit reports the three Prisma/effect high entries tracked below.

Full and production-only npm audits both report the following pinned dependencies. Public deployment requires a patch review and repeat audit.

- Backend: Prisma CLI 7.10.1 → @prisma/config 7.10.1 → effect 3.20.0. The three high package entries share GHSA-7589-6fvf-x4pw (effect through 3.22.0). This concerns schema-template regular expressions in the tooling chain. npm includes the CLI in the production dependency graph despite its direct devDependency declaration. The config package pins effect exactly. Review a compatible patched Prisma release; npm's suggested 6.12.0 downgrade does not preserve the current stack.
- Frontend: direct runtime Next.js 16.4.3 falls within the affected ranges ending at 16.4.4. Cache and response isolation advisories are GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8, GHSA-pc58-hwjq-p385, GHSA-rhh4-g77r-r9qj and GHSA-vvgp-ww4w-46vf. Other advisories are GHSA-7qx7-33qx-rqx2 (image optimization) and GHSA-f3mh-rxg3-f5g2 (Edge response headers). npm proposes 16.4.6. Schedule approval and regression testing for that core version change. One moderate package entry represents these seven advisories.
- Fixed the development-only path eslint-config-next → typescript-eslint 8.72.1 → typescript-estree → minimatch 10.2.6 (GHSA-g3hv-75wg-m249, affected versions 7.0.0 through 11.0.0). Updating typescript-eslint within its existing range to 8.74.0 removed the related entries from the full audit.
