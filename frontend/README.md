# CAFlow frontend

The Next.js App Router homepage shows the status of the Express API. It uses a shared Axios client and system fonts. Tailwind CSS 4 runs through PostCSS in both Turbopack development and Webpack production builds.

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

The homepage should center the status panel throughout the viewport and show the backend health message.
