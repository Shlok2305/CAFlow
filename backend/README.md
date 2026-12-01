# Backend setup

From this directory, run:

```powershell
npm ci
npm run prisma:generate
npm run prisma:validate
```

Installation and generation work before database configuration. For local runtime, copy .env.example to .env on first setup, configure DATABASE_URL for your local development database and supply a private random JWT_SECRET. Configure FRONTEND_URL and PORT if overriding the local defaults. Verify the target before applying existing migrations to a new development database with the installed Prisma CLI and migrate deploy.

Run npm run dev for development. npm run build generates the Prisma client and compiles TypeScript. npm start runs the compiled service. GET /api/v1/health checks process availability and GET /api/v1/db-health checks connectivity.

Run `npm run seed:demo` to create the local CAFlow Developer account and synthetic Retail and Clothing businesses. Its password is generated in the ignored `.env.demo` file unless `DEMO_PASSWORD` is set privately. Use `developer@caflow.example` at the login page. The seed only accepts verified local `caflow` or `caflow_test`, uses the registration service and normal business APIs, and can be rerun safely. It creates products and variants, inventory movements, contacts, posted documents, payments, expenses, low-stock examples and manual compliance tasks. Demo GST registration is unregistered, with no GSTIN.

Email verification and password recovery use one-time, hashed account-action tokens. In local development, `MAIL_MODE=capture` stores messages in ignored `.local-mail/`. Configure `MAIL_MODE=brevo`, a verified bare-email `MAIL_FROM` and a backend-only `BREVO_API_KEY` for HTTPS delivery, or retain `MAIL_MODE=smtp` with the SMTP variables. Production rejects capture mode and incomplete mail settings. Email links use `FRONTEND_URL`. Existing users are not automatically verified: use the resend verification flow. The guarded demo seed marks only its local synthetic account verified.

Production also requires an HTTPS `FRONTEND_URL`, a private `DATABASE_URL`, `REDIS_URL`, `TRUST_PROXY_HOPS` matching the trusted reverse proxy, and a strong `JWT_SECRET`. Startup fails if Redis is unavailable. Use a private TLS Redis endpoint when deploying across multiple instances; it stores shared limits for authentication, recovery, invitations and assistant requests. Local development continues to use in-memory limits. Request IDs appear in response headers and operational logs omit request bodies and credentials. Business settings exposes owner/admin activity history. Provisioning and production connectivity checks remain deployment tasks.

For Vercel staging, import `backend` as a separate Express project on Node 24. The default export in `src/server.ts` serves the function without a port listener; local `npm run dev` and `npm start` remain unchanged. Set `DATABASE_URL` to a pooled Neon TLS URL, `DATABASE_POOL_MAX` to a small measured per-instance pool, `REDIS_URL` to an Upstash `rediss://` URL, and `CRON_SECRET` to 32 random bytes encoded as base64url or hex. Set `AI_PROVIDER=mock` with no Gemini key in hosted staging. The daily Vercel Cron route requires a bearer scheduler secret; verify platform delivery through deployment protection before relying on it. Set `DIRECT_DATABASE_URL` only in a protected migration runner. See the [deployment plan](../docs/DEPLOYMENT-PLAN.md).

`AI_PROVIDER=mock` is the development default. For real Gemini calls, configure `GEMINI_API_KEY` privately and use a verified synthetic `caflow_test` database with `AI_PROVIDER=gemini` and `AI_SYNTHETIC_DATA_VERIFIED=true` in the invoking process. Confirm the database contains only synthetic data before enabling that flag. The configured model is `gemini-3.5-flash-lite`. Provider calls, including tool rounds, count toward shared database-backed limits.

Run npm run test:unit for isolated HTTP and error tests. For integration tests, set TEST_DATABASE_URL privately in the invoking process to a dedicated local PostgreSQL database named caflow_test. The integration suite uses existing migrations and synthetic accounts. npm run test:integration runs that suite and npm test runs both suites. Treat any nonzero exit as a failure.

## Session operations

After checking the PostgreSQL server address, database name and schema for the intended environment, apply reviewed migrations with the local Prisma CLI. For local development use caflow, and for write tests use only caflow_test.

Generate at least 32 random bytes with a password manager or cryptographically secure generator and store them privately as JWT_SECRET. For a temporary PowerShell process secret without printing its value, run:

```powershell
$env:JWT_SECRET = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
```

Supply the trusted frontend Origin header when exercising register, login or logout from a command-line client. Preserve its cookie jar for /me and logout.

After verifying the intended database, run npm run sessions:cleanup to remove expired or revoked sessions. Those records are eligible immediately. Schedule explicitly according to operational retention requirements. Cleanup is independent of access enforcement.

For non-Vercel production, schedule `npm run auth:cleanup` as a single periodic job with production database credentials. Vercel staging uses the secret-protected daily Cron route. It removes only expired/revoked sessions, expired account-action tokens and expired invitations. A PostgreSQL advisory transaction lock makes overlapping runs on multiple instances safe and idempotent. Monitor the exit status and counts; keep it outside ordinary user requests. Do not run it against an unverified database target. Audit and financial records are never removed.

Authorized CSV downloads use `GET /api/v1/businesses/:businessId/reports/trends.csv` and `GET /api/v1/businesses/:businessId/compliance/register.csv?kind=sales|purchases`. They read in bounded batches and stream the response; the on-screen report safety limits remain separate. Vercel's 120-second external rewrite ceiling may stop a long export; benchmark large synthetic CSVs before staging use and shorten ranges or implement an authorized asynchronous export when needed.
