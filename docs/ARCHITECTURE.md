# Architecture

Next.js frontend → Express REST API → Prisma ORM → PostgreSQL.

The frontend uses the App Router and a shared credentialed Axios client. Express mounts routes under /api/v1. Auth requests pass through independent IP limiters, Zod validation and the authentication service. Registration stores a bcrypt hash. Login returns a one-hour HS256 JWT in an HttpOnly, SameSite=Lax cookie with Secure enabled in production.

User and Business have a many-to-many relationship through BusinessMember. Each user/business pair is unique and carries an OWNER, ADMIN, EMPLOYEE or ACCOUNTANT role. Future business endpoints must verify membership and role for each selected business before reading or writing tenant data.

Future financial records require decimal-safe monetary types and auditable transactions. The planned AI assistant will use authorized read-only backend tools with the same tenant boundary.

## Authentication sessions

The additive 20261129000000_auth_sessions migration creates Session with a UUID-valued text key, user foreign key, creation, expiration and optional revocation timestamps. Indexes cover userId, expiresAt and revokedAt. User deletion or ID updates cascade to its sessions. The database stores session metadata only.

The API signs HS256 claims sub (user UUID), jti (session UUID), iat, exp, iss (caflow-api) and aud (caflow-web). The absolute window is one hour. Older cookies without session claims require login again. The host-only token cookie uses Path=/, HttpOnly, SameSite=Lax and Secure in production. Authentication checks the signature, required claims, ownership, expiration and revocation before returning user data.

| Route under /api/v1/auth | Contract |
|---|---|
| POST /register | Validates and creates an account, returns safe user fields with 201. Duplicate email returns 409. |
| POST /login | Creates a session, issues its cookie, returns safe user fields. Invalid credentials return 401. |
| GET /me | Returns id, name, email and createdAt for a valid session, or 401. Responses use no-store. |
| POST /logout | Revokes the presented session and clears its cookie. Repeated logout succeeds. A database failure is an error. |

Configure the exact frontend origin in FRONTEND_URL and API base in NEXT_PUBLIC_API_URL. State-changing browser requests require matching Origin, or an absolute Referer with that origin when Origin is absent. OPTIONS preflights and public health reads remain available. Use HTTPS and same-site frontend/API hosts in production. Review reverse-proxy trust and distributed rate limiting for the actual topology.
