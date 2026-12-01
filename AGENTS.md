# Working on CAFlow

Prioritize complete, maintainable and high-quality implementations. Inspect relevant files before implementation and resolve implementation errors autonomously within the approved scope. Do not perform comprehensive repository audits for every task; perform one after approximately 5–6 implementation milestones or when explicitly requested. Run targeted tests when required by the feature. Always verify security-sensitive changes, database migrations, tenant isolation and financial calculations when affected. Avoid repeating unrelated tests and production builds unnecessarily. Maintain accurate project documentation. Review intended changes and protect secrets before committing and pushing.

CAFlow serves Indian RETAIL and CLOTHING businesses. Keep the Next.js 16, React 19, TypeScript and Tailwind 4 frontend separate from the Express 5, Node.js 24, TypeScript and PostgreSQL backend. The browser calls the versioned API through the shared Axios client.

- Use PowerShell-compatible commands on Windows. Run npm commands in the relevant application directory. See each application's README for environment setup.
- Backend uses strict NodeNext ESM. Use .js suffixes for local runtime imports and type-only imports where appropriate.
- Use the locked Prisma 7 client, CLI and PostgreSQL adapter. Run npm run prisma:generate after installing dependencies. Keep generated files ignored.
- Validate external inputs on the server before database or cryptographic work. Keep credentials, cookies, tokens, request bodies and database URLs out of logs, Git and reports.
- Verify the database target before migrations. Use only the explicitly configured disposable test database for integration writes. Obtain approval for schema or migration changes and destructive database actions.
- Authorize business-scoped operations on the server against the user's membership and role for the selected business. A user may belong to multiple businesses.
- Run backend npm run test:unit, npm run test:integration and npm run build for authentication changes. Verify frontend changes with typecheck, lint, build and a browser where rendering matters.
- Inspect Git status before editing. Preserve existing user work. Review staged and unstaged diffs, new files, generated artifacts and secret handling before committing. Follow the task's commit and push instructions.

- Keep session verification and revocation on the API. Use the shared credentialed Axios instance, exact trusted browser origins and the guarded local test database for browser write tests.
