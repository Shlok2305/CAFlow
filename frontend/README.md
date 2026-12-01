# CAFlow frontend

The Next.js App Router serves the public landing page, registration and login forms, a protected dashboard, and API diagnostics at /status. It uses a shared Axios client and system fonts. Tailwind CSS 4 runs through PostCSS in both Turbopack development and Webpack production builds.

## Local setup

Use Node.js 24. Run these commands from the frontend directory in PowerShell. Copy the environment template on first setup and set NEXT_PUBLIC_API_URL to the public API base URL before building. Its local default is http://localhost:5000/api/v1.

```powershell
npm ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Open http://localhost:3000 with the backend running. See the [backend setup](../backend/README.md) for database and API configuration.

## Production checks

```powershell
npx --no-install tsc --noEmit
npm run lint
npm run build
npm start
```

Open /register to create an account and /login to sign in. The dashboard verifies the HttpOnly cookie through GET /api/v1/auth/me on entry, on returning to the tab, and periodically while visible. A 401 sends the visitor to login. Connection failures show a retry action. Logout revokes the current session through the API. Credentials are never stored in browser storage.

For development use the same hostname for the frontend and backend. Configure the exact frontend origin on the API for credentialed CORS and trusted-origin validation. Production requires HTTPS and a same-site deployment for the current cookie policy.

On Vercel staging, import `frontend` as its own Next.js project. Set `NEXT_PUBLIC_API_URL=/api/v1` and server/build-only `API_UPSTREAM_ORIGIN` to the exact HTTPS backend origin. The rewrite keeps API requests on the frontend browser origin and responses uncached. Protect **both** Vercel projects; verify cookies, login/logout, Origin/Referer and streaming on the hosted deployment. When `API_UPSTREAM_ORIGIN` is unset, local development retains the direct API URL. See the [deployment plan](../docs/DEPLOYMENT-PLAN.md).

Run npm run test:e2e with TEST_DATABASE_URL set privately to the dedicated local caflow_test database, local Chrome installed, both production builds available, and ports 3000 and 5000 free. The runner starts both services and removes its synthetic account afterward.

Run `npm run test:e2e -- --catalogue` with the same setup for the focused catalogue and inventory smoke check. It creates a product, records stock, checks movement history and switches between synthetic businesses.

Run `npm run test:e2e -- --transactions` for the focused supplier, purchase and sales smoke check. It uses the same disposable database guard and removes its synthetic businesses afterward.
