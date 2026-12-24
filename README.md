# CAFlow

CAFlow is a multi-tenant finance and GST compliance-support application for Indian retail and clothing businesses. The web application supports registration, login, a session-protected dashboard and logout. Express verifies the signed cookie and its database session on each protected request.

Use Node.js 24 and PostgreSQL 18 for local development. Install each application's dependencies from its own directory. Follow the [backend setup](backend/README.md) and [frontend setup](frontend/README.md). From the repository root, run `npm run dev` to start both applications. The frontend and backend retain separate package configurations; their individual `npm run dev` commands also work.

Start with the [CAFlow master guide](docs/MASTER-GUIDE.md) for the project map, business rules, local setup, and a reusable AI handoff.

See [architecture](docs/ARCHITECTURE.md), [milestones](docs/ROADMAP.md), and [open tasks](docs/TASKS.md).

## Local demo

After configuring and migrating the local backend database, run `npm run seed:demo` from `backend`. The command creates the `developer@caflow.example` account and an ignored `backend/.env.demo` file containing its generated password. Open that file privately to log in. You can also set `DEMO_PASSWORD` in your local process before the first run. Rerunning the command fills missing demo fixtures without duplicating records. The two businesses are Demo Retail Store and Demo Clothing Store, both unregistered for GST.

The command accepts only verified loopback `caflow` or `caflow_test` databases and refuses production. Gemini remains on the mock provider for local development. Real free-tier calls require an API key and explicit synthetic-data verification on `caflow_test`. See the [backend setup](backend/README.md) for the relevant environment variables.

New accounts must verify their email before login. Development mail is captured in ignored `backend/.local-mail/`; open the message locally and follow its link. Existing accounts remain unverified until they use the resend flow. The guarded demo seed explicitly verifies only its synthetic developer account. Configure SMTP before running the API in production.
