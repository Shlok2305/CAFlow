# Backend setup

From this directory, run:

```powershell
npm ci
npm run prisma:generate
npm run prisma:validate
```

Installation and generation work before database configuration. For local runtime, copy .env.example to .env on first setup, configure DATABASE_URL for your local development database and supply a private random JWT_SECRET. Configure FRONTEND_URL and PORT if overriding the local defaults. Verify the target before applying existing migrations to a new development database with the installed Prisma CLI and migrate deploy.

Run npm run dev for development. npm run build generates the Prisma client and compiles TypeScript. npm start runs the compiled service. GET /api/v1/health checks process availability and GET /api/v1/db-health checks connectivity.

Run npm run test:unit for isolated HTTP and error tests. For integration tests, set TEST_DATABASE_URL privately in the invoking process to a dedicated local PostgreSQL database named caflow_test. The integration suite uses existing migrations and synthetic accounts. npm run test:integration runs that suite and npm test runs both suites. Treat any nonzero exit as a failure.
