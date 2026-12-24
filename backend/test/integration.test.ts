import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type Server } from "node:net";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { after, before, test, type TestContext } from "node:test";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { Client } from "pg";

const secret = randomBytes(32).toString("hex");
const runId = randomUUID();
const password = " SyntheticPass123 ";
const emails = new Set<string>();
const testBusinesses = new Set<string>();
let prisma: typeof import("../src/lib/prisma.js").default;
let createApp: typeof import("../src/app.js").createApp;
let mailServer: Server;
const capturedMail: string[] = [];

function fixture(label: string) {
  const email = `${runId}-${label}@example.test`;
  emails.add(email);
  return { name: "Integration User", email, password };
}

before(async () => {
  // Set the application's datasource before importing anything that loads dotenv or Prisma.
  const supplied = process.env.TEST_DATABASE_URL;
  if (!supplied) throw new Error("Set TEST_DATABASE_URL explicitly to the dedicated local caflow_test database.");
  let url: URL;
  try { url = new URL(supplied); } catch { throw new Error("Invalid test database URL."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.pathname !== "/caflow_test" || url.hash
    || [...url.searchParams].some(([key, value]) => key !== "schema" || value !== "public")) {
    throw new Error("Test database must be loopback caflow_test with the public schema.");
  }
  // Prevent inherited libpq overrides from redirecting connections or the search path.
  for (const key of Object.keys(process.env)) if (/^PG/i.test(key)) delete process.env[key];
  process.env.DATABASE_URL = url.href;
  process.env.CAFLOW_INTEGRATION_TEST = "true";
  process.env.JWT_SECRET = secret;
  process.env.NODE_ENV = "production";
  process.env.FRONTEND_URL = "http://localhost:3000";
  mailServer = createServer(socket => {
    socket.write("220 localhost ESMTP\r\n");
    let buffer = "";
    let inData = false;
    let message = "";
    socket.on("data", chunk => {
      buffer += chunk.toString();
      let end: number;
      while ((end = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (inData) {
          if (line === ".") { capturedMail.push(message); message = ""; inData = false; socket.write("250 accepted\r\n"); }
          else message += line + "\n";
        } else if (/^EHLO/i.test(line)) socket.write("250-localhost\r\n250 AUTH PLAIN\r\n");
        else if (/^AUTH /i.test(line)) socket.write("235 authenticated\r\n");
        else if (/^DATA/i.test(line)) { inData = true; socket.write("354 continue\r\n"); }
        else if (/^QUIT/i.test(line)) { socket.write("221 bye\r\n"); socket.end(); }
        else socket.write("250 ok\r\n");
      }
    });
  }).listen(0, "127.0.0.1");
  await once(mailServer, "listening");
  process.env.MAIL_MODE = "smtp";
  process.env.MAIL_FROM = "CAFlow Test <test@caflow.example>";
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String((mailServer.address() as AddressInfo).port);
  process.env.SMTP_USER = "test";
  process.env.SMTP_PASSWORD = "synthetic";

  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    // GitHub's loopback-published PostgreSQL service reports its Docker bridge IP.
    const ciDockerService = process.env.GITHUB_ACTIONS === "true"
      && process.env.CAFLOW_CI_POSTGRES_SERVICE === "true";
    const { rows: [target] } = await client.query(
      "SELECT current_database() = 'caflow_test' AND current_schema() = 'public' " +
      "AND (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1' " +
      "OR ($1::boolean AND inet_server_addr() <<= inet '172.16.0.0/12')) AS verified",
      [ciDockerService]
    );
    assert.ok(target.verified);
  } catch {
    throw new Error("Could not verify the live dedicated local test database. Migrations were withheld.");
  } finally {
    await client.end();
  }

  const require = createRequire(import.meta.url);
  const cli = resolve(dirname(require.resolve("prisma/package.json")), require("prisma/package.json").bin.prisma);
  const migrate = spawnSync(process.execPath, [cli, "migrate", "deploy"], {
    env: process.env, stdio: "ignore", timeout: 60_000,
  });
  if (migrate.status !== 0) throw new Error("Migration deploy failed on the verified test database.");
  ({ default: prisma } = await import("../src/lib/prisma.js"));
  ({ createApp } = await import("../src/app.js"));
});

after(async () => {
  if (mailServer) await new Promise<void>(resolve => mailServer.close(() => resolve()));
  if (!prisma) return;
  try {
    // Disposable, verified caflow_test fixtures only. Production code has no deletion path.
    await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" DISABLE TRIGGER audit_log_no_update');
    try { await prisma.auditLog.deleteMany({ where: { businessId: { in: [...testBusinesses] } } }); }
    finally { await prisma.$executeRawUnsafe('ALTER TABLE "AuditLog" ENABLE TRIGGER audit_log_no_update'); }
    await prisma.business.deleteMany({ where: { id: { in: [...testBusinesses] } } });
    const where = { email: { in: [...emails] } };
    await prisma.user.deleteMany({ where });
    assert.equal(await prisma.user.count({ where }), 0, "Synthetic fixture cleanup failed");
  } finally {
    await prisma.$disconnect();
  }
});

async function start(t: TestContext, autoVerify = true) {
  const server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  return async (path: string, input?: object, options: RequestInit = {}) => {
    const response = await fetch(origin + path, {
      method: input ? "POST" : "GET",
      headers: input ? { "content-type": "application/json", origin: "http://localhost:3000" } : {},
      body: input ? JSON.stringify(input) : undefined,
      signal: AbortSignal.timeout(10_000),
      ...options,
    });
    const body = response.status === 204 ? null : response.headers.get("content-type")?.includes("text/csv")
      ? await response.text() : await response.json();
    if (autoVerify && path === "/auth/register" && response.status === 201 && input && "email" in input) {
      await prisma.user.update({ where: { email: String(input.email).trim().toLowerCase() }, data: { emailVerifiedAt: new Date() } });
    }
    return { status: response.status, body, headers: response.headers };
  };
}

test("verification and reset links are single-use, expire, and revoke sessions", async t => {
  const send = await start(t, false);
  const account = fixture("recovery");
  assert.equal((await send("/auth/register", account)).status, 201);
  assert.equal((await send("/auth/login", account)).status, 403);
  const unverified = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
  const { issueSession } = await import("../src/modules/auth/session.js");
  const legacySession = await issueSession(unverified.id);
  assert.equal((await send("/businesses", undefined, { headers: { cookie: `token=${legacySession.token}` } })).status, 403);
  const verification = /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  assert.ok(verification);
  assert.equal((await send("/auth/verify-email", { token: verification })).status, 200);
  assert.equal((await send("/auth/verify-email", { token: verification })).status, 400);
  const login = await send("/auth/login", account);
  assert.equal(login.status, 200);
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  assert.equal((await send("/auth/me", undefined, { headers: { cookie } })).status, 200);
  const unknown = await send("/auth/forgot-password", { email: fixture("missing-recovery").email });
  const known = await send("/auth/forgot-password", { email: account.email });
  assert.deepEqual(unknown.body, known.body);
  const reset = /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  assert.ok(reset);
  const newPassword = "Replacement123";
  assert.equal((await send("/auth/reset-password", { token: reset, password: newPassword })).status, 200);
  assert.equal((await send("/auth/reset-password", { token: reset, password: newPassword })).status, 400);
  assert.equal((await send("/auth/me", undefined, { headers: { cookie } })).status, 401);
  assert.equal((await send("/auth/login", account)).status, 401);
  assert.equal((await send("/auth/login", { email: account.email, password: newPassword })).status, 200);
  assert.equal((await send("/auth/forgot-password", { email: account.email })).status, 200);
  const expired = /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  assert.ok(expired);
  const digest = (await import("node:crypto")).createHash("sha256").update(expired).digest("hex");
  await prisma.accountActionToken.update({ where: { tokenHash: digest }, data: { expiresAt: new Date(0) } });
  assert.equal((await send("/auth/reset-password", { token: expired, password: newPassword })).status, 400);
});

test("resend supersedes verification and password change revokes concurrent sessions", async t => {
  const send = await start(t, false);
  const account = fixture("change-password");
  assert.equal((await send("/auth/register", account)).status, 201);
  const first = /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  assert.ok(first);
  assert.equal((await send("/auth/resend-verification", { email: account.email })).status, 200);
  const second = /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  assert.ok(second && second !== first);
  assert.equal((await send("/auth/verify-email", { token: first })).status, 400);
  assert.equal((await send("/auth/verify-email", { token: second })).status, 200);
  const login = await send("/auth/login", account);
  assert.equal(login.status, 200);
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  assert.equal((await send("/auth/change-password", { currentPassword: "Wrong1234", password: "ChangedPass123" }, { headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" } })).status, 400);
  assert.equal((await send("/auth/me", undefined, { headers: { cookie } })).status, 200);
  const [changed, concurrent] = await Promise.all([
    send("/auth/change-password", { currentPassword: password, password: "ChangedPass123" }, { headers: { cookie, origin: "http://localhost:3000", "content-type": "application/json" } }),
    send("/auth/login", account),
  ]);
  assert.equal(changed.status, 200);
  if (concurrent.status === 200) {
    const racedCookie = (concurrent.headers.get("set-cookie") ?? "").split(";")[0];
    assert.equal((await send("/auth/me", undefined, { headers: { cookie: racedCookie } })).status, 401);
  } else assert.equal(concurrent.status, 401);
  assert.equal((await send("/auth/me", undefined, { headers: { cookie } })).status, 401);
  assert.equal((await send("/auth/login", { email: account.email, password: "ChangedPass123" })).status, 200);
});

test("registration persists a normalized account and gives identical public responses for duplicates", async t => {
  const send = await start(t);
  const account = fixture("registration");
  const result = await send("/auth/register", { ...account, email: " " + account.email.toUpperCase() + " " });
  assert.equal(result.status, 201);
  assert.equal(result.body.success, true);
  assert.equal("data" in result.body, false);
  const row = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
  assert.ok(row.password !== password && await bcrypt.compare(password, row.password));
  assert.ok(!(await bcrypt.compare(password.trim(), row.password)));
  assert.ok(!JSON.stringify(result.body).includes(row.password));
  const duplicate = await send("/auth/register", account);
  assert.equal(duplicate.status, 201);
  assert.deepEqual(duplicate.body, result.body);
});

test("concurrent registration preserves database uniqueness", async t => {
  const send = await start(t);
  const account = fixture("concurrent");
  const results = await Promise.all([send("/auth/register", account), send("/auth/register", account)]);
  assert.deepEqual(results.map(result => result.status).sort(), [201,201]);
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal(await prisma.user.count({ where: { email: account.email } }), 1);
});

test("invalid and weak registration bodies create no test accounts", async t => {
  const send = await start(t);
  const account = fixture("invalid");
  for (const input of [{ email: account.email }, { ...account, name: 5 }, { ...account, email: "invalid" }, { ...account, password: "weak" }, { ...account, password: "noUpperOrNumber" }]) {
    assert.equal((await send("/auth/register", input)).status, 400);
  }
  assert.equal(await prisma.user.count({ where: { email: account.email } }), 0);
});

test("password boundary uses UTF-8 bytes and accepts complete multibyte passwords at 72 bytes", async t => {
  const send = await start(t);
  const account = fixture("unicode");
  const boundary = "Aa1!" + "🪷".repeat(17);
  assert.equal(Buffer.byteLength(boundary), 72);
  for (const oversized of [boundary + "é", "Aa1" + "x".repeat(70)]) {
    assert.equal((await send("/auth/register", { ...account, password: oversized })).status, 400);
    const login = await send("/auth/login", { email: account.email, password: oversized });
    assert.equal(login.status, 400);
    assert.equal(login.headers.has("set-cookie"), false);
  }
  assert.equal(await prisma.user.count({ where: { email: account.email } }), 0);
  assert.equal((await send("/auth/register", { ...account, password: boundary })).status, 201);
  assert.equal((await send("/auth/login", { email: account.email, password: boundary })).status, 200);
});

test("login returns safe fields, verifies normalized email, and issues the expected signed production cookie", async t => {
  const send = await start(t);
  const account = fixture("login");
  const registration = await send("/auth/register", account);
  assert.equal(registration.status, 201);
  const result = await send("/auth/login", { email: account.email.toUpperCase(), password });
  assert.equal(result.status, 200);
  assert.deepEqual(Object.keys(result.body.data).sort(), ["createdAt","email","id","name"]);
  const cookie = result.headers.get("set-cookie") ?? "";
  for (const attribute of ["HttpOnly","Secure","SameSite=Lax","Path=/"]) {
    assert.ok(cookie.split("; ").includes(attribute), `Missing cookie attribute ${attribute}`);
  }
  const token = /^token=([^;]+)/.exec(cookie)?.[1];
  assert.ok(token);
  const claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
  assert.ok(typeof claims === "object" && claims.exp && claims.iat);
  assert.equal(claims.sub, result.body.data.id);
  assert.equal(claims.exp - claims.iat, 3600);
  const maxAge = Number(/Max-Age=(\d+)/i.exec(cookie)?.[1]);
  assert.ok(maxAge >= 3598 && maxAge <= 3600);
  const expiry = /Expires=([^;]+)/i.exec(cookie)?.[1];
  assert.ok(expiry && Math.abs(Date.parse(expiry) - claims.exp * 1000) <= 1000);
  assert.ok(typeof claims.jti === "string");
  const session = await prisma.session.findUniqueOrThrow({ where: { id: claims.jti } });
  assert.equal(session.userId, claims.sub);
  assert.equal(session.expiresAt.getTime(), claims.exp * 1000);
  assert.equal(session.revokedAt, null);
  assert.ok(!cookie.toLowerCase().includes("domain="));
  assert.ok(!JSON.stringify(result.body).includes(session.id));
  assert.ok(!JSON.stringify(result.body).includes(token));
  assert.ok(!JSON.stringify(result.body).includes(password));
});

test("profile edits require an authenticated session and accept only a display name", async t => {
  const send = await start(t);
  const account = fixture("profile");
  await send("/auth/register", account);
  const login = await send("/auth/login", account);
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const headers = { "content-type": "application/json", origin: "http://localhost:3000" };
  const patch = (body: object, requestHeaders = headers) =>
    send("/auth/me", body, { method: "PATCH", headers: requestHeaders });
  assert.equal((await patch({ name: "New name" })).status, 401);
  const trusted = { ...headers, cookie };
  assert.equal((await patch({ name: "New name" }, { ...trusted, origin: "https://untrusted.example" })).status, 403);
  assert.equal((await patch({ name: "New name", email: "other@example.test" }, trusted)).status, 400);
  const updated = await patch({ name: "  New name  " }, trusted);
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body.data, { ...login.body.data, name: "New name" });
  assert.deepEqual((await send("/auth/me", undefined, { headers: { cookie } })).body.data, updated.body.data);
});

test("unknown email and incorrect password yield identical generic errors without cookies", async t => {
  const send = await start(t);
  const account = fixture("wrong-password");
  assert.equal((await send("/auth/register", account)).status, 201);
  for (const email of [account.email, fixture("unknown").email]) {
    const failure = await send("/auth/login", { email, password: "IncorrectPassword1" });
    assert.equal(failure.status, 401);
    assert.deepEqual(failure.body, { success: false, message: "Invalid email or password" });
    assert.equal(failure.headers.has("set-cookie"), false);
  }
  assert.equal(await prisma.session.count({ where: { user: { email: account.email } } }), 0);
});

test("API and database health respond through the actual application", async t => {
  const send = await start(t);
  for (const path of ["/health","/db-health"]) {
    const response = await send(path);
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  }
});

type Send = Awaited<ReturnType<typeof start>>;
const trusted = "http://localhost:3000";

test("team invitations are single-use and tenant role boundaries apply immediately", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "team-owner");
  const employee = await signedIn(send, "team-employee");
  const admin = await signedIn(send, "team-admin");
  const outsider = await signedIn(send, "team-outsider");
  const business = await catalogueBusiness(send, owner.token, "Team secured", "RETAIL");
  const other = await catalogueBusiness(send, outsider.token, "Other team", "RETAIL");
  const request = business.request;
  const tokenFromMail = () => /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  const invited = await request("/team/invitations", "POST", { email: employee.account.email, role: "EMPLOYEE" });
  assert.equal(invited.status, 201);
  const firstToken = tokenFromMail(); assert.ok(firstToken);
  const stored = await prisma.businessInvitation.findUniqueOrThrow({ where: { id: invited.body.data.id } });
  assert.notEqual(stored.tokenHash, firstToken);
  assert.equal((await request(`/team/invitations/${stored.id}/resend`, "POST", {})).status, 200);
  const token = tokenFromMail(); assert.ok(token && token !== firstToken);
  const accept = (authToken: string, value: string) => send("/invitations/accept", { token: value },
    { headers: { cookie: `token=${authToken}`, origin: trusted, "content-type": "application/json" } });
  assert.equal((await accept(employee.token, firstToken)).status, 400);
  assert.equal((await accept(outsider.token, token)).status, 400);
  assert.equal((await accept(employee.token, token)).status, 200);
  assert.equal((await accept(employee.token, token)).status, 400);
  assert.equal((await request("/team/invitations", "POST", { email: employee.account.email, role: "EMPLOYEE" })).status, 409);
  const member = await prisma.businessMember.findUniqueOrThrow({ where: { userId_businessId: { userId: employee.user.id, businessId: business.id } } });
  const cross = catalogueRequest(send, outsider.token, business.id);
  assert.equal((await cross(`/team/members/${member.id}`, "DELETE")).status, 404);
  const adminInvite = await request("/team/invitations", "POST", { email: admin.account.email, role: "ADMIN" });
  assert.equal(adminInvite.status, 201);
  assert.equal((await accept(admin.token, tokenFromMail()!)).status, 200);
  const adminRequest = catalogueRequest(send, admin.token, business.id);
  assert.equal((await adminRequest("/team/invitations", "POST", { email: outsider.account.email, role: "ADMIN" })).status, 403);
  const ownerMember = await prisma.businessMember.findUniqueOrThrow({ where: { userId_businessId: { userId: owner.user.id, businessId: business.id } } });
  assert.equal((await adminRequest(`/team/members/${ownerMember.id}`, "DELETE")).status, 403);
  assert.equal((await adminRequest(`/team/members/${member.id}`, "PATCH", { role: "ACCOUNTANT" })).status, 200);
  const employeeRequest = catalogueRequest(send, employee.token, business.id);
  assert.equal((await employeeRequest("/customers", "POST", { name: "Must be denied" })).status, 403);
  assert.equal((await request(`/team/members/${member.id}`, "DELETE")).status, 200);
  assert.equal((await employeeRequest("")).status, 404);
  const pending = await request("/team/invitations", "POST", { email: outsider.account.email, role: "EMPLOYEE" });
  assert.equal(pending.status, 201);
  const pendingToken = tokenFromMail(); assert.ok(pendingToken);
  assert.equal((await request(`/team/invitations/${pending.body.data.id}`, "DELETE")).status, 200);
  assert.equal((await accept(outsider.token, pendingToken)).status, 400);
  const reissued = await request("/team/invitations", "POST", { email: outsider.account.email, role: "EMPLOYEE" });
  assert.equal(reissued.status, 201);
  const expiringToken = tokenFromMail(); assert.ok(expiringToken);
  await prisma.businessInvitation.update({ where: { id: reissued.body.data.id }, data: { expiresAt: new Date(0) } });
  assert.equal((await accept(outsider.token, expiringToken)).status, 400);
  assert.equal((await catalogueRequest(send, outsider.token, other.id)("/team/members")).status, 200);
});

test("audit records are tenant-scoped, append-only and follow committed changes", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "audit-owner");
  const outsider = await signedIn(send, "audit-outsider");
  const business = await catalogueBusiness(send, owner.token, "Audit secured", "RETAIL");
  const request = business.request;
  assert.equal((await request("", "PATCH", { name: "Audit updated" })).status, 200);
  const audit = await request("/audit-logs");
  assert.equal(audit.status, 200);
  const row = audit.body.data.items.find((item: { action: string }) => item.action === "business.update");
  assert.ok(row && row.entityId === business.id && row.actorId === owner.user.id);
  assert.equal((await catalogueRequest(send, outsider.token, business.id)("/audit-logs")).status, 404);
  assert.equal((await request("/audit-logs", "POST", {})).status, 404);
  const before = await prisma.auditLog.count({ where: { businessId: business.id } });
  await assert.rejects(prisma.$transaction(async tx => {
    await tx.auditLog.create({ data: { businessId: business.id, actorId: owner.user.id, action: "rolled.back", entityType: "Test", entityId: business.id, requestId: "test", metadata: {} } });
    throw new Error("rollback");
  }));
  assert.equal(await prisma.auditLog.count({ where: { businessId: business.id } }), before);
  assert.ok(!JSON.stringify(audit.body).includes(password));
  await assert.rejects(prisma.auditLog.update({ where: { id: row.id }, data: { action: "tampered" } }));
  await assert.rejects(prisma.auditLog.delete({ where: { id: row.id } }));
});

test("a newly registered user verifies email before accepting an invitation", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "team-new-owner");
  const business = await catalogueBusiness(send, owner.token, "New user team", "RETAIL");
  const newcomer = fixture("team-new-user");
  const invited = await business.request("/team/invitations", "POST", { email: newcomer.email, role: "ACCOUNTANT" });
  assert.equal(invited.status, 201);
  const extract = () => /#token=([A-Za-z0-9_-]{43})/.exec((capturedMail.at(-1) ?? "").replace(/=3D/gi, "=").replace(/=\n/g, ""))?.[1];
  const invitationToken = extract(); assert.ok(invitationToken);
  const fresh = await start(t, false);
  assert.equal((await fresh("/auth/register", newcomer)).status, 201);
  assert.equal((await fresh("/auth/login", newcomer)).status, 403);
  const verificationToken = extract(); assert.ok(verificationToken);
  assert.equal((await fresh("/auth/verify-email", { token: verificationToken })).status, 200);
  const login = await fresh("/auth/login", newcomer); assert.equal(login.status, 200);
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  const accept = () => fresh("/invitations/accept", { token: invitationToken }, { headers: { cookie, origin: trusted, "content-type": "application/json" } });
  const results = await Promise.all([accept(), accept()]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 400]);
  assert.equal((await prisma.businessMember.count({ where: { businessId: business.id, user: { email: newcomer.email } } })), 1);
});

async function signedIn(send: Send, label: string) {
  const account = fixture(label);
  const registration = await send("/auth/register", account);
  assert.equal(registration.status, 201);
  const login = await send("/auth/login", account);
  assert.equal(login.status, 200);
  const token = /^token=([^;]+)/.exec(login.headers.get("set-cookie") ?? "")?.[1];
  assert.ok(token);
  const claims = jwt.verify(token, secret, {
    algorithms: ["HS256"], issuer: "caflow-api", audience: "caflow-web",
  });
  assert.ok(typeof claims === "object" && typeof claims.jti === "string");
  return { account, token, claims, user: login.body.data };
}

const me = (send: Send, token: string) =>
  send("/auth/me", undefined, { headers: { cookie: "token=" + token } });
const logout = (send: Send, token: string) =>
  send("/auth/logout", {}, { headers: { origin: trusted, cookie: "token=" + token } });

function catalogueRequest(send: Send, token: string, businessId = "") {
  return (path: string, method = "GET", body?: object) => send(
    `/businesses${businessId ? "/" + businessId : ""}${path}`,
    body,
    { method, headers: { cookie: "token=" + token, origin: trusted, "content-type": "application/json" } }
  );
}

async function catalogueBusiness(send: Send, token: string, name: string, businessType = "CLOTHING") {
  const result = await catalogueRequest(send, token)("", "POST", { name, businessType });
  assert.equal(result.status, 201);
  const id: string = result.body.data.id;
  testBusinesses.add(id);
  return { id, request: catalogueRequest(send, token, id) };
}

type BusinessRequest = ReturnType<typeof catalogueRequest>;

async function transactionVariant(request: BusinessRequest, sku: string, openingStock = "0") {
  const result = await request("/products", "POST", {
    name: `Product ${sku}`, unit: "piece",
    variants: [{ sku, openingStock, purchaseCost: "100.23", sellingPrice: "123.45" }],
  });
  assert.equal(result.status, 201);
  return { productId: result.body.data.id as string, variantId: result.body.data.variants[0].id as string };
}

async function transactionContact(request: BusinessRequest, kind: "customers" | "suppliers", name: string) {
  const result = await request("/" + kind, "POST", { name, phone: "+91 99999 99999", email: "fixture@example.test", notes: "Fixture" });
  assert.equal(result.status, 201);
  return result.body.data.id as string;
}

const transactionDate = "2026-11-30";

test("assistant mock answers scoped questions and protects conversations", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "assistant-owner");
  const outsider = await signedIn(send, "assistant-outsider");
  const business = await catalogueBusiness(send, owner.token, "Assistant fixture", "RETAIL");
  const other = await catalogueBusiness(send, outsider.token, "Other assistant fixture", "RETAIL");
  const ownerRequest = business.request;
  const outsiderRequest = catalogueRequest(send, outsider.token, business.id);
  const created = await ownerRequest("/assistant/conversations", "POST", {});
  assert.equal(created.status, 201);
  const path = `/assistant/conversations/${created.body.data.id}`;
  assert.equal((await outsiderRequest(path)).status, 404);
  const answered = await ownerRequest(path + "/messages", "POST", { content: "Show low stock" });
  assert.equal(answered.status, 200);
  assert.deepEqual(answered.body.data.sources, ["inventory_low_stock"]);
  assert.match(answered.body.data.reply.content, /CAFlow recorded transactions/);
  const financial = await ownerRequest(path + "/messages", "POST", { content: "Summarize sales and purchases" });
  assert.equal(financial.status, 200);
  assert.deepEqual(financial.body.data.sources, ["sales_purchases"]);
  assert.equal((await ownerRequest(path)).body.data.messages.length, 4);
  await prisma.aiMessage.createMany({ data: Array.from({ length: 45 }, (_, index) => ({
    conversationId: created.body.data.id, role: "assistant", content: `Older fixture ${index}`,
    createdAt: new Date(Date.UTC(2026, 10, 1, 0, index)),
  })) });
  const latest = await ownerRequest(path);
  assert.equal(latest.body.data.messages.length, 40);
  assert.ok(latest.body.data.nextCursor);
  const earlier = await ownerRequest(`${path}?before=${latest.body.data.nextCursor}`);
  assert.equal(earlier.body.data.messages.length, 9);
  assert.equal(earlier.body.data.nextCursor, null);
  assert.equal(earlier.body.data.messages[0].content, "Older fixture 0");
  const foreignConversation = await prisma.aiConversation.create({ data: {
    businessId: other.id, userId: outsider.user.id, title: "Foreign fixture",
  } });
  const foreignMessage = await prisma.aiMessage.create({ data: { conversationId: foreignConversation.id, role: "user", content: "Foreign" } });
  assert.equal((await ownerRequest(`${path}?before=${foreignMessage.id}`)).status, 404);
  await prisma.aiConversation.createMany({ data: Array.from({ length: 55 }, (_, index) => ({
    businessId: business.id, userId: owner.user.id, title: `Paged fixture ${index}`,
    updatedAt: new Date(Date.UTC(2026, 10, 2, 0, index)),
  })) });
  const firstConversations = await ownerRequest("/assistant/conversations");
  assert.equal(firstConversations.body.data.length, 50);
  const secondConversations = await ownerRequest(`/assistant/conversations?before=${firstConversations.body.nextCursor}`);
  assert.equal(secondConversations.body.data.length, 6);
  assert.equal(secondConversations.body.nextCursor, null);
  assert.equal((await ownerRequest(`/assistant/conversations?before=${foreignConversation.id}`)).status, 404);
  assert.equal((await other.request(path)).status, 404);
  await prisma.businessMember.create({ data: { businessId: business.id, userId: outsider.user.id, role: "EMPLOYEE" } });
  assert.equal((await outsiderRequest("/assistant/conversations")).status, 403);
  assert.equal((await ownerRequest(path, "DELETE")).status, 204);
  assert.equal((await ownerRequest(path)).status, 404);
});

test("GST computes domestic components, preserves posted snapshots and isolates compliance access", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "gst-owner");
  const staff = await signedIn(send, "gst-staff");
  const tenant = await catalogueBusiness(send, owner.token, "GST fixtures", "RETAIL");
  const other = await catalogueBusiness(send, staff.token, "GST separate", "RETAIL");
  const staffRequest = catalogueRequest(send, staff.token, tenant.id);
  const { request } = tenant;
  const regular = {
    gstRegistrationStatus: "REGISTERED", gstNumber: "27ABCDE1234F1Z5", gstLegalName: "Fixture Legal",
    gstStateCode: "27", gstScheme: "REGULAR", gstFilingFrequency: "MONTHLY",
  };
  assert.ok([400, 409].includes((await request("", "PATCH", { ...regular, gstStateCode: "04" })).status));
  assert.equal((await request("", "PATCH", regular)).status, 200);
  const variant = await transactionVariant(request, "GST", "20");
  assert.equal((await request("/products/" + variant.productId, "PATCH", { hsnCode: "6109", gstRate: "18" })).status, 200);
  const salesInput = (state: string) => ({
    date: transactionDate, gst: { placeOfSupplyStateCode: state },
    items: [{ variantId: variant.variantId, quantity: "1", unitPrice: "100", discount: "10" }],
  });
  const local = await request("/sales", "POST", salesInput("27"));
  assert.equal(local.status, 201);
  const localPath = "/sales/" + local.body.data.id;
  assert.equal(Number(local.body.data.tax), 16.2);
  assert.equal(Number(local.body.data.items[0].cgstAmount), 8.1);
  assert.equal(Number(local.body.data.items[0].sgstAmount), 8.1);
  assert.equal(local.body.data.gstSnapshot.taxType, "CGST_SGST");
  assert.equal((await request(localPath + "/post", "POST", {})).status, 200);
  const interstate = await request("/sales", "POST", salesInput("04"));
  assert.equal(interstate.status, 201);
  assert.equal(interstate.body.data.gstSnapshot.taxType, "IGST");
  assert.equal(Number(interstate.body.data.items[0].igstAmount), 16.2);
  assert.equal((await request("/products/" + variant.productId, "PATCH", { hsnCode: "6203", gstRate: "5" })).status, 200);
  const posted = await request(localPath);
  assert.equal(posted.body.data.items[0].hsnCode, "6109");
  assert.equal(Number(posted.body.data.items[0].gstRate), 18);
  assert.deepEqual(posted.body.data.gstSnapshot, local.body.data.gstSnapshot);
  const report = "/compliance/report?taxPeriod=2026-11";
  const complete = await request(report);
  assert.equal(complete.status, 200);
  assert.equal(complete.body.data.summary.indicativeTaxLiability, "16.20");
  assert.equal(complete.body.data.gstr1.b2cCount, 1);
  const gstExport = await request("/compliance/register.csv?kind=sales&taxPeriod=2026-11");
  assert.equal(gstExport.status, 200);
  assert.match(gstExport.body, /Document number,|"Document number"/);
  assert.match(gstExport.body, /16\.20/);
  assert.equal((await request("/compliance/report?from=2026-12-01&to=2026-12-31")).body.data.sales.length, 0);
  const cancelledPath = "/sales/" + interstate.body.data.id;
  assert.equal((await request(cancelledPath + "/post", "POST", {})).status, 200);
  assert.equal((await request("", "PATCH", { ...regular, gstNumber: "04ABCDE1234F1Z5", gstStateCode: "04" })).status, 200);
  const ut = await request("/sales", "POST", salesInput("04"));
  assert.equal(ut.status, 201);
  assert.equal(ut.body.data.gstSnapshot.taxType, "CGST_UTGST");
  assert.equal(Number(ut.body.data.items[0].utgstAmount), 2.25);
  const rounding = await request("/sales", "POST", {
    ...salesInput("04"), items: [{ variantId: variant.variantId, quantity: "1", unitPrice: "0.50" }],
  });
  assert.equal(rounding.status, 201);
  assert.equal(Number(rounding.body.data.items[0].cgstAmount), 0.01);
  assert.equal(Number(rounding.body.data.items[0].utgstAmount), 0.01);
  const supplierId = await transactionContact(request, "suppliers", "Fixture GST supplier");
  const purchase = await request("/purchases", "POST", {
    ...salesInput("04"), supplierId, gst: { placeOfSupplyStateCode: "04", supplierGstin: "27ABCDE1234F1Z5" },
  });
  assert.equal(purchase.status, 201);
  assert.equal(purchase.body.data.gstSnapshot.taxType, "IGST");
  assert.equal((await request("/purchases/" + purchase.body.data.id + "/post", "POST", {})).status, 200);
  const inward = (await request(report)).body.data;
  assert.equal(inward.summary.recordedPurchaseTax, "4.50");
  assert.equal(inward.summary.potentialInputTaxCredit, "4.50");
  assert.equal(inward.summary.verifiedInputTaxCredit, null);
  assert.equal(inward.purchaseHsn[0].hsnCode, "6203");
  const legacy = await request("/sales", "POST", {
    date: transactionDate, items: [{ variantId: variant.variantId, quantity: "1", unitPrice: "10" }],
  });
  assert.equal(legacy.status, 201);
  assert.equal(legacy.body.data.gstSnapshot, null);
  assert.equal((await request("/sales/" + legacy.body.data.id + "/post", "POST", {})).status, 200);
  assert.equal((await request(cancelledPath + "/cancel", "POST", {})).status, 200);
  assert.equal((await request("", "PATCH", { gstScheme: "COMPOSITION" })).status, 200);
  const outdated = "/sales/" + ut.body.data.id;
  assert.equal((await request(outdated + "/post", "POST", {})).status, 409);
  assert.equal((await request(outdated)).body.data.status, "DRAFT");
  assert.ok([400, 409, 422].includes((await request("/sales", "POST", salesInput("04"))).status));

  assert.equal((await staffRequest(report)).status, 404);
  assert.equal((await other.request(localPath)).status, 404);
  const overview = await request(report);
  assert.equal(overview.status, 200);
  assert.equal(Number(overview.body.data.summary.sales.cgst), 8.1);
  assert.equal(Number(overview.body.data.summary.sales.sgst), 8.1);
  assert.equal(Number(overview.body.data.summary.purchases.igst), 4.5);
  assert.equal(overview.body.data.summary.incompleteSales, 1);
  assert.equal(overview.body.data.summary.cancelledSales, 1);
  assert.equal(overview.body.data.summary.verifiedInputTaxCredit, null);
  assert.equal(overview.body.data.summary.indicativeTaxLiability, null);
  const member = await prisma.businessMember.create({ data: { businessId: tenant.id, userId: staff.user.id, role: "EMPLOYEE" } });
  assert.equal((await staffRequest(report)).status, 403);
  assert.equal((await staffRequest("/compliance/register.csv?kind=sales&taxPeriod=2026-11")).status, 403);
  assert.equal((await staffRequest("/compliance/tasks")).status, 403);
  await prisma.businessMember.update({ where: { id: member.id }, data: { role: "ACCOUNTANT" } });
  assert.equal((await staffRequest(report)).status, 200);
  const reviewTask = {
    title: "Review fixture tax", description: "Reconcile document snapshots", taxPeriod: "2026-11", dueDate: "2026-12-31",
  };
  assert.equal((await staffRequest("/compliance/tasks", "POST", { ...reviewTask, sourceUrl: "invalid" })).status, 400);
  assert.equal((await staffRequest("/compliance/tasks", "POST", { ...reviewTask, sourceUrl: "https://example.test" })).status, 400);
  const task = await staffRequest("/compliance/tasks", "POST", {
    ...reviewTask, sourceUrl: "https://www.gst.gov.in/",
  });
  assert.equal(task.status, 201);
  assert.equal((await staffRequest("/compliance/tasks", "POST", {
    kind: "REMINDER", title: "Reminder fixture", description: "Manual reminder", taxPeriod: "2026-11", dueDate: "2026-12-31",
  })).status, 403);
  assert.equal((await other.request("/compliance/tasks/" + task.body.data.id, "PATCH", { completed: true })).status, 404);
  const completed = await staffRequest("/compliance/tasks/" + task.body.data.id, "PATCH", { completed: true });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.data.status, "COMPLETED");
});

test("GST CSV streams beyond the interactive register limit without partial report totals", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "gst-stream-owner");
  const business = await catalogueBusiness(send, owner.token, "GST stream fixture", "RETAIL");
  await prisma.salesInvoice.createMany({ data: Array.from({ length: 2001 }, (_, index) => ({
    businessId: business.id, number: `STREAM-${index}`, date: new Date("2026-11-30T00:00:00.000Z"),
    status: "POSTED", subtotal: "1.00", discount: "0.00", tax: "0.00", total: "1.00",
  })) });
  assert.equal((await business.request("/compliance/report?taxPeriod=2026-11")).status, 400);
  const exported = await business.request("/compliance/register.csv?kind=sales&taxPeriod=2026-11");
  assert.equal(exported.status, 200);
  assert.equal((exported.body.match(/STREAM-\d+/g) ?? []).length, 2001);
});

test("financial overview separates date-filtered payments and carried balances by tenant and role", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "reports-owner");
  const staff = await signedIn(send, "reports-staff");
  const business = await catalogueBusiness(send, owner.token, "Report fixtures", "RETAIL");
  const other = await catalogueBusiness(send, staff.token, "Other report fixtures", "RETAIL");
  const staffRequest = catalogueRequest(send, staff.token, business.id);
  const { request } = business;
  const { variantId } = await transactionVariant(request, "REPORTING", "10");
  const supplierId = await transactionContact(request, "suppliers", "Report Supplier");
  const expense = { title: "Report expense", category: "SUPPLIES", amount: "0.30",
    date: transactionDate, paymentMethod: "CASH" };
  const entry = await request("/expenses", "POST", expense);
  assert.equal(entry.status, 201);
  const discarded = await request("/expenses", "POST", { ...expense, amount: "10.00" });
  assert.equal((await request("/expenses/" + discarded.body.data.id + "/cancel", "POST", {})).status, 200);
  assert.equal((await other.request("/expenses", "POST", expense)).status, 201);

  const sale = await request("/sales", "POST", {
    date: "2026-11-29", items: [{ variantId, quantity: "1", unitPrice: "1.10" }],
  });
  const purchase = await request("/purchases", "POST", {
    supplierId, date: transactionDate, items: [{ variantId, quantity: "1", unitPrice: "2.20" }],
  });
  assert.equal(sale.status, 201);
  assert.equal(purchase.status, 201);
  const salesPath = "/sales/" + sale.body.data.id;
  const purchasePath = "/purchases/" + purchase.body.data.id;
  for (const path of [salesPath, purchasePath]) assert.equal((await request(path + "/post", "POST", {})).status, 200);
  const payment = (amount: string, date = transactionDate) => ({ amount, date, requestId: randomUUID(), paymentMethod: "UPI" });
  assert.equal((await request(salesPath + "/payments", "POST", payment("0.10"))).status, 201);
  assert.equal((await request(purchasePath + "/payments", "POST", payment("0.20"))).status, 201);
  assert.equal((await request(purchasePath + "/payments", "POST", payment("0.50", "2026-12-01"))).status, 201);
  const reversed = await request(salesPath + "/payments", "POST", payment("0.50"));
  assert.equal((await request(salesPath + "/payments/" + reversed.body.data.id + "/cancel", "POST", {})).status, 200);

  const report = "/reports/summary?from=2026-11-30&to=2026-11-30";
  const expected = {
    sales: "0.00", purchases: "2.20", expenses: "0.30", customerPayments: "0.10",
    supplierPayments: "0.20", receivables: "1.00", payables: "2.00",
  };
  const legacyTotals = (data: Record<string, unknown>) =>
    Object.fromEntries(Object.keys(expected).map(key => [key, data[key]]));
  const period = (await request(report)).body.data;
  const dashboard = (await request("/reports/dashboard?from=2026-11-30&to=2026-11-30")).body.data;
  assert.equal(dashboard.netRevenue, period.netRevenue);
  assert.equal(dashboard.grossProfit, period.grossProfit);
  assert.equal(dashboard.inventoryValue, period.inventoryValue);
  assert.deepEqual(legacyTotals(period), expected);
  assert.equal(period.netRevenue, "0.00");
  assert.equal(period.cogs, "0.00");
  assert.equal(period.netCashMovement, "-0.40");
  const trendsExport = await request("/reports/trends.csv?from=2026-11-30&to=2026-11-30");
  assert.equal(trendsExport.status, 200);
  assert.match(trendsExport.body, /2026-11-30/);
  assert.match(trendsExport.body, /2\.20/);
  const all = (await request("/reports/summary")).body.data;
  assert.equal(all.sales, "1.10");
  assert.equal(all.payables, "1.50");
  assert.equal(all.supplierPayments, "0.70");
  assert.equal((await request("/reports/summary?from=2026-12-01&to=2026-11-30")).status, 400);
  assert.equal((await staffRequest(report)).status, 404);
  assert.equal((await staffRequest("/reports/dashboard")).status, 404);
  assert.equal((await other.request(report)).body.data.purchases, "0.00");
  const member = await prisma.businessMember.create({ data: { businessId: business.id, userId: staff.user.id, role: "EMPLOYEE" } });
  assert.equal((await staffRequest(report)).status, 403);
  assert.equal((await staffRequest("/reports/trends.csv?from=2026-11-30&to=2026-11-30")).status, 403);
  assert.equal((await staffRequest("/reports/dashboard")).status, 403);
  for (const role of ["ACCOUNTANT", "ADMIN"] as const) {
    await prisma.businessMember.update({ where: { id: member.id }, data: { role } });
    assert.deepEqual(legacyTotals((await staffRequest(report)).body.data), expected);
  }
});

test("financial costing uses weighted average and preserves cost snapshots through reversals", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "costing-owner");
  const business = await catalogueBusiness(send, owner.token, "Weighted cost fixtures", "RETAIL");
  const { request } = business;
  const { productId, variantId } = await transactionVariant(request, "WEIGHTED-COST", "10");
  const supplierId = await transactionContact(request, "suppliers", "Cost fixture supplier");
  const inventoryValue = async () => (await prisma.productVariant.findUniqueOrThrow({
    where: { id: variantId }, select: { inventoryValue: true },
  })).inventoryValue?.toFixed(2);
  assert.equal(await inventoryValue(), "1002.30");

  const purchase = await request("/purchases", "POST", {
    supplierId, date: transactionDate,
    items: [{ variantId, quantity: "10", unitPrice: "200.57", discount: "5.70", taxRate: "10" }],
  });
  assert.equal(purchase.status, 201);
  const purchasePath = "/purchases/" + purchase.body.data.id;
  assert.equal((await request(purchasePath + "/post", "POST", {})).status, 200);
  assert.equal(await inventoryValue(), "3002.30");
  const detail = (await request("/products/" + productId)).body.data.variants[0];
  assert.equal(Number(detail.averageUnitCost), 150.115);
  const employee = await signedIn(send, "costing-employee");
  await prisma.businessMember.create({
    data: { businessId: business.id, userId: employee.user.id, role: "EMPLOYEE" },
  });
  const employeeRequest = catalogueRequest(send, employee.token, business.id);
  const employeeProduct = await employeeRequest("/products/" + productId);
  assert.equal(employeeProduct.status, 200);
  for (const field of ["averageUnitCost", "inventoryValue", "purchaseCost"])
    assert.equal(field in employeeProduct.body.data.variants[0], false, field);
  assert.equal((await employeeRequest("/inventory/movements", "POST", {
    variantId, type: "STOCK_IN", quantity: "1", unitCost: "1", reason: "Unauthorized cost fixture",
  })).status, 403);

  const sale = await request("/sales", "POST", {
    date: transactionDate, items: [{ variantId, quantity: "4", unitPrice: "200", taxRate: "10" }],
  });
  assert.equal(sale.status, 201);
  const saleId: string = sale.body.data.id;
  const salePath = "/sales/" + saleId;
  assert.equal((await request(salePath + "/post", "POST", {})).status, 200);
  const snapshot = async () => (await prisma.salesInvoice.findUniqueOrThrow({
    where: { id: saleId }, select: { costOfGoodsSold: true },
  })).costOfGoodsSold?.toFixed(2);
  assert.equal(await snapshot(), "600.46");
  assert.equal(await inventoryValue(), "2401.84");
  assert.equal((await request(`/products/${productId}/variants/${variantId}`, "PATCH", { purchaseCost: "999" })).status, 200);
  assert.equal(await snapshot(), "600.46");
  assert.equal(await inventoryValue(), "2401.84");
  assert.equal((await request("/expenses", "POST", {
    title: "Cost fixture expense", category: "SUPPLIES", amount: "0.13", date: transactionDate, paymentMethod: "CASH",
  })).status, 201);
  const report = (await request("/reports/summary?from=2026-11-30&to=2026-11-30")).body.data;
  assert.equal(report.netRevenue, "800.00");
  assert.equal(report.cogs, "600.46");
  assert.equal(report.grossProfit, "199.54");
  assert.equal(report.grossMargin, "24.94");
  assert.equal(report.operatingProfit, "199.41");
  assert.equal(report.netCashMovement, "-0.13");
  assert.equal(report.inventoryValue, "2401.84");
  assert.equal(report.incompleteSaleCount, 0);
  assert.equal(report.uncostedVariantCount, 0);
  const dashboard = (await request("/reports/dashboard?from=2026-11-30&to=2026-11-30")).body.data;
  for (const field of ["netRevenue", "grossProfit", "inventoryValue", "incompleteSaleCount", "uncostedVariantCount"])
    assert.equal(dashboard[field], report[field]);
  assert.deepEqual(report.topProducts, [{ name: "Product WEIGHTED-COST", quantity: "4", revenue: "800.00" }]);
  assert.equal((await request(`/products/${productId}`, "PATCH", { name: "Renamed cost fixture" })).status, 200);
  const renamedReport = (await request("/reports/summary?from=2026-11-30&to=2026-11-30")).body.data;
  assert.deepEqual(renamedReport.topProducts, report.topProducts);
  assert.equal((await request("/reports/summary?from=2025-01-01&to=2026-11-30")).status, 400);
  assert.deepEqual(report.trends, {
    daily: [{ period: transactionDate, sales: "800.00", purchases: "2200.00" }],
    monthly: [{ period: "2026-11", sales: "800.00", purchases: "2200.00" }],
  });

  const receipt = await request("/purchases", "POST", {
    supplierId, date: transactionDate,
    items: [{ variantId, quantity: "4", unitPrice: "250" }],
  });
  assert.equal(receipt.status, 201);
  const receiptPath = "/purchases/" + receipt.body.data.id;
  assert.equal((await request(receiptPath + "/post", "POST", {})).status, 200);
  assert.equal(await inventoryValue(), "3401.84");
  assert.equal(await snapshot(), "600.46");
  assert.equal((await request(salePath + "/cancel", "POST", {})).status, 200);
  assert.equal(await snapshot(), "600.46");
  assert.equal(await inventoryValue(), "4002.30");
  const ledger = await prisma.stockMovement.findMany({
    where: { businessId: business.id, documentId: saleId }, orderBy: { position: "asc" },
    select: { type: true, costAmount: true },
  });
  assert.deepEqual(ledger.map(row => [row.type, row.costAmount?.abs().toFixed(2)]),
    [["SALE", "600.46"], ["SALE_RETURN", "600.46"]]);
  assert.equal((await request(purchasePath + "/cancel", "POST", {})).status, 200);
  assert.equal(await inventoryValue(), "2334.68");
  assert.equal((await request(receiptPath + "/cancel", "POST", {})).status, 200);
  assert.equal(await inventoryValue(), "1667.63");
  const adjust = (quantity: string) => request("/inventory/movements", "POST", {
    variantId, type: "ADJUSTMENT", quantity, reason: "Fixture stock recount",
  });
  assert.equal((await adjust("2")).status, 201);
  assert.equal(await inventoryValue(), "2001.15");
  assert.equal((await adjust("-2")).status, 201);
  assert.equal(await inventoryValue(), "1667.63");
  const reversed = (await request("/reports/summary")).body.data;
  assert.equal(reversed.sales, "0.00");
  assert.equal(reversed.purchases, "0.00");
  assert.equal(reversed.cogs, "0.00");
  assert.deepEqual(reversed.trends, { daily: [], monthly: [] });
  assert.deepEqual(reversed.topProducts, []);
});

test("financial costing reports incomplete legacy balances without estimating profit", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "costing-legacy");
  const { request } = await catalogueBusiness(send, owner.token, "Legacy cost fixtures", "RETAIL");
  const { variantId } = await transactionVariant(request, "LEGACY-STOCK", "10");
  // Recreate the null inventory value left by the additive migration for existing stock.
  await prisma.productVariant.update({ where: { id: variantId }, data: { inventoryValue: null } });
  const sale = await request("/sales", "POST", {
    date: transactionDate, items: [{ variantId, quantity: "1", unitPrice: "200" }],
  });
  assert.equal(sale.status, 201);
  assert.equal((await request("/sales/" + sale.body.data.id + "/post", "POST", {})).status, 200);
  const data = (await request("/reports/summary")).body.data;
  assert.equal(data.netRevenue, "200.00");
  for (const field of ["cogs", "grossProfit", "grossMargin", "operatingProfit", "inventoryValue"])
    assert.equal(data[field], null, field);
  assert.equal(data.incompleteSaleCount, 1);
  assert.equal(data.uncostedVariantCount, 1);
  const empty = await request("/inventory/movements", "POST", {
    variantId, type: "STOCK_OUT", quantity: "9", reason: "Fixture legacy stock depletion",
  });
  assert.equal(empty.status, 201);
  const recovered = (await request("/reports/summary")).body.data;
  assert.equal(recovered.cogs, null);
  assert.equal(recovered.inventoryValue, "0.00");
  assert.equal(recovered.uncostedVariantCount, 0);
  assert.equal((await request("/inventory/movements", "POST", {
    variantId, type: "STOCK_IN", quantity: "2", unitCost: "17.25", reason: "Fixture known cost replenishment",
  })).status, 201);
  const replenished = (await request("/reports/summary")).body.data;
  assert.equal(replenished.inventoryValue, "34.50");
  assert.equal(replenished.cogs, null);
});

test("customer payments settle posted invoices exactly and serialize competing financial writes", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "payments-owner");
  const staff = await signedIn(send, "payments-staff");
  const business = await catalogueBusiness(send, owner.token, "Payment fixtures", "RETAIL");
  const separate = await catalogueBusiness(send, staff.token, "Separate payment fixtures", "RETAIL");
  const staffRequest = catalogueRequest(send, staff.token, business.id);
  const { variantId } = await transactionVariant(business.request, "PAYMENTS", "20");
  const customerId = await transactionContact(business.request, "customers", "Customer payment fixture");
  const createInvoice = async () => {
    const result = await business.request("/sales", "POST", {
      customerId, date: transactionDate, items: [{ variantId, quantity: "1", unitPrice: "10.30" }],
    });
    assert.equal(result.status, 201);
    return "/sales/" + result.body.data.id;
  };
  const invoice = await createInvoice();
  const path = invoice + "/payments";
  const payment = { requestId: randomUUID(), amount: "3.10", date: transactionDate, paymentMethod: "UPI" };
  assert.equal((await business.request(path, "POST", payment)).status, 409);
  assert.equal((await business.request(invoice + "/post", "POST", {})).status, 200);
  assert.equal((await business.request(path)).body.data.paymentStatus, "UNPAID");
  assert.equal((await staffRequest(path)).status, 404);
  assert.equal((await separate.request(path, "POST", payment)).status, 404);
  assert.equal((await separate.request("/customers/" + customerId + "/balance")).status, 404);
  assert.equal((await business.request(path, "POST", { ...payment, amount: "-1" })).status, 400);

  await prisma.businessMember.create({ data: { businessId: business.id, userId: staff.user.id, role: "EMPLOYEE" } });
  const recorded = await Promise.all([staffRequest(path, "POST", payment), staffRequest(path, "POST", payment)]);
  assert.deepEqual(recorded.map(result => result.status).sort(), [200, 201]);
  const first = recorded[0].body.data.id;
  assert.equal(first, recorded[1].body.data.id);
  assert.equal(recorded[0].body.data.createdBy.id, staff.user.id);
  assert.equal((await staffRequest(path, "POST", { ...payment, amount: "3.11" })).status, 409);
  assert.equal((await staffRequest(path + "/" + first + "/cancel", "POST", {})).status, 403);
  const partial = await business.request(path);
  assert.equal(partial.body.data.paymentStatus, "PARTIALLY_PAID");
  assert.equal(partial.body.data.paidAmount, "3.10");
  assert.equal(partial.body.data.outstanding, "7.20");
  assert.equal(partial.body.data.payments.length, 1);
  assert.equal((await business.request(invoice + "/cancel", "POST", {})).status, 409);
  assert.equal((await business.request(path, "POST", { ...payment, requestId: randomUUID(), amount: "7.21" })).status, 409);

  const competing = await Promise.all([0, 1].map(() => business.request(path, "POST", {
    ...payment, requestId: randomUUID(), amount: "7.20",
  })));
  assert.deepEqual(competing.map(result => result.status).sort(), [201, 409]);
  const settled = await business.request(path);
  assert.equal(settled.body.data.paymentStatus, "PAID");
  assert.equal(settled.body.data.outstanding, "0.00");
  assert.equal(settled.body.data.payments.length, 2);
  assert.deepEqual((await business.request("/customer-balances/summary")).body.data,
    { paidAmount: "10.30", outstanding: "0.00" });
  const member = { userId_businessId: { userId: staff.user.id, businessId: business.id } };
  await prisma.businessMember.update({ where: member, data: { role: "ACCOUNTANT" } });
  assert.equal((await staffRequest(path)).status, 200);
  assert.equal((await staffRequest(path, "POST", { ...payment, requestId: randomUUID() })).status, 403);
  assert.equal((await staffRequest(path + "/" + first + "/cancel", "POST", {})).status, 403);
  for (const entry of settled.body.data.payments) {
    assert.equal((await business.request(path + "/" + entry.id + "/cancel", "POST", {})).status, 200);
  }
  assert.deepEqual((await business.request("/customers/" + customerId + "/balance")).body.data,
    { paidAmount: "0.00", outstanding: "10.30" });
  assert.equal((await business.request(invoice + "/cancel", "POST", {})).status, 200);

  const racing = await createInvoice();
  assert.equal((await business.request(racing + "/post", "POST", {})).status, 200);
  const [pay, cancel] = await Promise.all([
    business.request(racing + "/payments", "POST", { ...payment, requestId: randomUUID() }),
    business.request(racing + "/cancel", "POST", {}),
  ]);
  assert.ok((pay.status === 201 && cancel.status === 409) || (pay.status === 409 && cancel.status === 200));
  const final = (await business.request(racing + "/payments")).body.data;
  assert.equal(final.paidAmount, pay.status === 201 ? "3.10" : "0.00");
});

test("supplier payments serialize settlement and cancellation within the authorized business", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "supplier-payment-owner");
  const staff = await signedIn(send, "supplier-payment-staff");
  const { id, request } = await catalogueBusiness(send, owner.token, "Supplier payment fixtures", "RETAIL");
  const other = await catalogueBusiness(send, staff.token, "Separate supplier payment fixtures", "RETAIL");
  const staffRequest = catalogueRequest(send, staff.token, id);
  const { variantId } = await transactionVariant(request, "SUPPLIER-PAYMENTS");
  const supplierId = await transactionContact(request, "suppliers", "Supplier payment fixture");
  const createPurchase = async () => {
    const draft = await request("/purchases", "POST", {
      supplierId, date: transactionDate, items: [{ variantId, quantity: "1", unitPrice: "10.30" }],
    });
    assert.equal(draft.status, 201);
    return "/purchases/" + draft.body.data.id;
  };
  const purchase = await createPurchase();
  const path = purchase + "/payments";
  const payment = { requestId: randomUUID(), amount: "3.10", date: transactionDate, paymentMethod: "UPI", reference: "Fixture" };
  assert.equal((await request(path, "POST", payment)).status, 409);
  assert.equal((await request(purchase + "/post", "POST", {})).status, 200);
  assert.equal((await request(path)).body.data.paymentStatus, "UNPAID");
  assert.equal((await staffRequest(path)).status, 404);
  assert.equal((await other.request(path, "POST", payment)).status, 404);
  assert.equal((await other.request("/suppliers/" + supplierId + "/balance")).status, 404);
  assert.equal((await request(path, "POST", { ...payment, amount: "-1" })).status, 400);

  await prisma.businessMember.create({ data: { businessId: id, userId: staff.user.id, role: "EMPLOYEE" } });
  assert.equal((await staffRequest(path)).status, 403);
  assert.equal((await staffRequest("/supplier-balances/summary")).status, 403);
  assert.equal((await staffRequest(path, "POST", payment)).status, 403);
  const member = { userId_businessId: { userId: staff.user.id, businessId: id } };
  await prisma.businessMember.update({ where: member, data: { role: "ACCOUNTANT" } });
  assert.equal((await staffRequest(path)).status, 200);
  assert.equal((await staffRequest(path, "POST", payment)).status, 403);

  const retry = await Promise.all([request(path, "POST", payment), request(path, "POST", payment)]);
  assert.deepEqual(retry.map(result => result.status).sort(), [200, 201]);
  const paymentId = retry[0].body.data.id;
  const cancelPath = path + "/" + paymentId + "/cancel";
  assert.equal(retry[1].body.data.id, paymentId);
  assert.equal(retry[0].body.data.createdBy.id, owner.user.id);
  assert.equal((await staffRequest(cancelPath, "POST", {})).status, 403);
  assert.equal((await request(path, "POST", { ...payment, amount: "3.11" })).status, 409);
  let history = (await request(path)).body.data;
  assert.equal(history.paymentStatus, "PARTIALLY_PAID");
  assert.equal(history.paidAmount, "3.10");
  assert.equal(history.outstanding, "7.20");
  assert.equal((await request(purchase + "/cancel", "POST", {})).status, 409);
  assert.equal((await request(path, "POST", { ...payment, requestId: randomUUID(), amount: "7.21" })).status, 409);
  const competing = await Promise.all([0, 1].map(() => request(path, "POST", {
    ...payment, requestId: randomUUID(), amount: "7.20",
  })));
  assert.deepEqual(competing.map(result => result.status).sort(), [201, 409]);
  history = (await request(path)).body.data;
  assert.equal(history.paymentStatus, "PAID");
  assert.equal(history.payments.length, 2);
  assert.deepEqual((await staffRequest("/supplier-balances/summary")).body.data,
    { paidAmount: "10.30", outstanding: "0.00" });
  await prisma.businessMember.update({ where: member, data: { role: "ADMIN" } });
  for (const entry of history.payments) {
    assert.equal((await staffRequest(path + "/" + entry.id + "/cancel", "POST", {})).status, 200);
  }
  assert.deepEqual((await request("/suppliers/" + supplierId + "/balance")).body.data,
    { paidAmount: "0.00", outstanding: "10.30" });
  assert.equal((await request(purchase + "/cancel", "POST", {})).status, 200);
  assert.equal((await request(path)).body.data.payments.filter((entry: { cancelledAt: string | null }) => entry.cancelledAt).length, 2);

  const racing = await createPurchase();
  assert.equal((await request(racing + "/post", "POST", {})).status, 200);
  const [pay, cancel] = await Promise.all([
    staffRequest(racing + "/payments", "POST", { ...payment, requestId: randomUUID() }),
    request(racing + "/cancel", "POST", {}),
  ]);
  assert.ok((pay.status === 201 && cancel.status === 409) || (pay.status === 409 && cancel.status === 200));
  assert.equal((await request(racing + "/payments")).body.data.paidAmount, pay.status === 201 ? "3.10" : "0.00");
});

test("expenses enforce tenant roles and sum only uncancelled Decimal amounts", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "expense-owner");
  const staff = await signedIn(send, "expense-staff");
  const business = await catalogueBusiness(send, owner.token, "Expense fixtures");
  const separate = await catalogueBusiness(send, staff.token, "Separate expense fixtures");
  const staffRequest = catalogueRequest(send, staff.token, business.id);
  const draft = { title: "Paper", category: "SUPPLIES", amount: "0.10", date: transactionDate, paymentMethod: "CASH" };
  const first = await business.request("/expenses", "POST", draft);
  assert.equal(first.status, 201);
  assert.equal(first.body.data.amount, "0.10");
  assert.equal(first.body.data.createdBy.id, owner.user.id);
  const path = "/expenses/" + first.body.data.id;
  assert.equal((await staffRequest("/expenses")).status, 404);
  assert.equal((await separate.request(path, "PATCH", { amount: "900" })).status, 404);
  assert.equal((await separate.request(path + "/cancel", "POST", {})).status, 404);
  const second = await business.request("/expenses", "POST", { ...draft, title: "Toner", amount: "0.20", paymentMethod: "UPI" });
  assert.equal(second.status, 201);
  assert.equal((await business.request("/expenses", "POST", { ...draft, amount: "1.001" })).status, 400);
  assert.equal((await business.request("/expenses", "POST", { ...draft, createdById: staff.user.id })).status, 400);
  const list = await business.request("/expenses?pageSize=1");
  assert.equal(list.body.data.length, 1);
  assert.equal(list.body.pagination.total, 2);
  assert.equal(list.body.expenseTotal, "0.30");
  assert.equal((await business.request("/expenses?q=paper&from=2026-11-30&to=2026-11-30")).body.expenseTotal, "0.10");
  assert.equal((await business.request("/expenses?from=2026-12-01")).body.expenseTotal, "0.00");
  assert.equal((await business.request("/expenses?from=2026-12-01&to=2026-11-30")).status, 400);

  await prisma.businessMember.create({ data: { businessId: business.id, userId: staff.user.id, role: "EMPLOYEE" } });
  assert.equal((await staffRequest("/expenses")).status, 403);
  assert.equal((await staffRequest("/expenses/summary")).status, 403);
  const where = { userId_businessId: { userId: staff.user.id, businessId: business.id } };
  await prisma.businessMember.update({ where, data: { role: "ACCOUNTANT" } });
  assert.equal((await staffRequest("/expenses/summary")).body.data.expenseTotal, "0.30");
  assert.equal((await staffRequest("/expenses")).status, 200);
  assert.equal((await staffRequest("/expenses", "POST", draft)).status, 403);
  assert.equal((await staffRequest(path, "PATCH", { title: "Denied" })).status, 403);
  assert.equal((await staffRequest(path + "/cancel", "POST", {})).status, 403);
  await prisma.businessMember.update({ where, data: { role: "ADMIN" } });
  assert.equal((await staffRequest(path, "PATCH", { amount: "0.31" })).body.data.amount, "0.31");
  assert.ok((await staffRequest(path + "/cancel", "POST", {})).body.data.cancelledAt);
  assert.equal((await business.request(path, "PATCH", { amount: "5" })).status, 409);
  assert.equal((await business.request("/expenses/summary")).body.data.expenseTotal, "0.20");
  const history = await business.request("/expenses");
  assert.equal(history.body.expenseTotal, "0.20");
  assert.equal(history.body.pagination.total, 2);
  assert.ok(history.body.data.find((row: { id: string }) => row.id === first.body.data.id).cancelledAt);
});

test("commerce contacts are searchable, isolated, role-scoped and archived with historical references", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "commerce-owner");
  const staff = await signedIn(send, "commerce-staff");
  const ownerBusiness = await catalogueBusiness(send, owner.token, "Commerce managers", "RETAIL");
  const staffBusiness = await catalogueBusiness(send, staff.token, "Commerce separate", "RETAIL");
  const employee = catalogueRequest(send, staff.token, ownerBusiness.id);
  const main = ownerBusiness.request;
  const customerId = await transactionContact(main, "customers", "Historical customer");
  const supplierId = await transactionContact(main, "suppliers", "Historical supplier");
  const secondSupplier = await transactionContact(staffBusiness.request, "suppliers", "Other supplier");
  const { variantId } = await transactionVariant(main, "SECURE-COMMERCE", "5");
  const outsideVariant = await transactionVariant(staffBusiness.request, "SECURE-COMMERCE", "5");
  const line = { variantId, quantity: "1", unitPrice: "123.45" };
  const purchase = { supplierId, date: transactionDate, items: [line] };
  const sale = { number: "SHARED-NUMBER", customerId, date: transactionDate, items: [line] };
  assert.equal((await employee("/customers")).status, 404);
  assert.equal((await staffBusiness.request("/customers/" + customerId)).status, 404);
  assert.equal((await send(`/businesses/${ownerBusiness.id}/customers`, { name: "Untrusted" }, {
    method: "POST", headers: {
      cookie: "token=" + owner.token, origin: "https://example.test", "content-type": "application/json",
    },
  })).status, 403);
  assert.equal((await main("/purchases", "POST", { ...purchase, supplierId: secondSupplier })).status, 404);
  assert.equal((await main("/sales", "POST", { ...sale, items: [{ ...line, variantId: outsideVariant.variantId }] })).status, 404);
  assert.equal((await staffBusiness.request("/sales", "POST", {
    number: sale.number, date: transactionDate, items: [{ ...line, variantId: outsideVariant.variantId }],
  })).status, 201);
  const search = await main("/customers?q=Historical&page=1&pageSize=1");
  assert.equal(search.status, 200);
  assert.equal(search.body.pagination.total, 1);
  assert.equal(search.body.data[0].id, customerId);
  assert.equal((await main("/customers/" + customerId, "PATCH", { address: "Fixture Lane" })).body.data.address, "Fixture Lane");

  const membershipKey = { userId_businessId: { userId: staff.user.id, businessId: ownerBusiness.id } };
  await prisma.businessMember.create({ data: { businessId: ownerBusiness.id, userId: staff.user.id, role: "EMPLOYEE" } });
  const secondCustomer = await transactionContact(employee, "customers", "Counter customer");
  assert.equal((await employee("/customers/" + secondCustomer)).status, 200);
  assert.equal((await employee("/suppliers")).status, 403);
  assert.equal((await employee("/purchases")).status, 403);
  assert.equal((await employee("/purchases", "POST", purchase)).status, 403);
  const summary = await employee("/transactions/summary");
  assert.equal(summary.status, 200);
  assert.ok(!Object.hasOwn(summary.body.data, "purchaseTotal"));
  const invoice = await employee("/sales", "POST", sale);
  assert.equal(invoice.status, 201);
  const invoicePath = "/sales/" + invoice.body.data.id;
  assert.equal((await staffBusiness.request(invoicePath)).status, 404);
  assert.equal((await employee(invoicePath + "/post", "POST", {})).status, 200);
  assert.ok(!JSON.stringify(invoice.body).includes("purchaseCost"));
  assert.equal((await employee(invoicePath + "/cancel", "POST", {})).status, 403);
  const receipt = await main("/purchases", "POST", purchase);
  assert.equal(receipt.status, 201);
  const receiptPath = "/purchases/" + receipt.body.data.id;
  assert.equal((await main(receiptPath + "/post", "POST", {})).status, 200);

  await prisma.businessMember.update({ where: membershipKey, data: { role: "ACCOUNTANT" } });
  assert.equal((await employee(receiptPath)).status, 200);
  assert.ok(Object.hasOwn((await employee("/transactions/summary")).body.data, "purchaseTotal"));
  assert.equal((await employee("/customers/" + customerId, "PATCH", { name: "Forbidden change" })).status, 403);
  assert.equal((await employee("/sales", "POST", sale)).status, 403);
  assert.equal((await employee(receiptPath + "/cancel", "POST", {})).status, 403);
  await prisma.businessMember.update({ where: membershipKey, data: { role: "ADMIN" } });
  assert.equal((await employee("/customers/" + customerId, "PATCH", { name: "Renamed customer" })).status, 200);
  assert.equal((await employee("/suppliers/" + supplierId, "PATCH", { name: "Renamed supplier" })).status, 200);
  assert.equal((await employee("/customers/" + customerId, "DELETE")).status, 200);
  assert.equal((await employee("/suppliers/" + supplierId, "DELETE")).status, 200);
  assert.equal((await main("/customers?active=false")).body.data[0].active, false);
  assert.equal((await main(invoicePath)).body.data.partyName, "Historical customer");
  assert.equal((await main(receiptPath)).body.data.partyName, "Historical supplier");
  assert.equal((await main("/sales", "POST", sale)).status, 404);
  assert.equal((await main("/purchases", "POST", purchase)).status, 404);
});

test("commerce computes rounded Decimal totals, snapshots catalogue data and reverses posted stock", async t => {
  const send = await start(t);
  const { token } = await signedIn(send, "commerce-money");
  const { id: businessId, request } = await catalogueBusiness(send, token, "Commerce amounts", "RETAIL");
  const supplierId = await transactionContact(request, "suppliers", "Wholesale");
  const first = await transactionVariant(request, "MONEY-FIRST");
  const second = await transactionVariant(request, "MONEY-SECOND");
  const stock = async (variantId: string) => (await prisma.productVariant.findUniqueOrThrow({
    where: { id: variantId }, select: { currentStock: true },
  })).currentStock.toString();
  const items = [
    { variantId: first.variantId, quantity: "1.125", unitPrice: "10.27", discount: "0.23", taxRate: "9", taxName: "Manual tax" },
    { variantId: second.variantId, quantity: "2.010", unitPrice: "3.50", discount: "0.05", taxRate: "12.5" },
  ];
  const draft = await request("/purchases", "POST", { supplierId, date: transactionDate, items });
  assert.equal(draft.status, 201);
  const receipt = draft.body.data;
  const receiptPath = "/purchases/" + receipt.id;
  assert.equal(receipt.status, "DRAFT");
  for (const [key, amount] of Object.entries({ subtotal: "18.59", discount: "0.28", tax: "1.89", total: "20.2" })) {
    assert.equal(receipt[key], amount, `Rounded purchase ${key}`);
  }
  assert.equal(await stock(first.variantId), "0");
  assert.equal(await prisma.stockMovement.count({ where: { businessId } }), 0);
  const draftEdit = await request(receiptPath, "PATCH", { notes: "Purchase draft revised" });
  assert.equal(draftEdit.status, 200);
  assert.equal(draftEdit.body.data.notes, "Purchase draft revised");
  assert.equal(draftEdit.body.data.status, "DRAFT");
  assert.equal((await request(receiptPath, "PATCH", { subtotal: "9999", status: "POSTED" })).status, 400);
  assert.equal(await prisma.stockMovement.count({ where: { businessId } }), 0);
  const posting = await Promise.all([
    request(receiptPath + "/post", "POST", {}), request(receiptPath + "/post", "POST", {}),
  ]);
  assert.deepEqual(posting.map(result => result.status).sort(), [200, 409]);
  assert.equal(await stock(first.variantId), "1.125");
  assert.equal(await stock(second.variantId), "2.01");
  assert.equal((await request(receiptPath, "PATCH", { notes: "Forbidden edit" })).status, 409);
  assert.equal((await request(receiptPath, "DELETE")).status, 404);
  const posted = await request("/purchases?status=POSTED&page=1&pageSize=1&q=" + encodeURIComponent(receipt.number));
  assert.equal(posted.status, 200);
  assert.equal(posted.body.pagination.total, 1);
  assert.equal(posted.body.data[0].id, receipt.id);
  assert.equal((await request("/transactions/summary")).body.data.purchaseTotal, "20.2");
  const sale = await request("/sales", "POST", {
    date: transactionDate, items: [{ variantId: first.variantId, quantity: "0.125", unitPrice: "19.99" }],
  });
  assert.equal(sale.status, 201);
  const salePath = "/sales/" + sale.body.data.id;
  assert.equal(sale.body.data.customerId, null);
  assert.equal(await stock(first.variantId), "1.125");
  assert.equal((await request(salePath + "/post", "POST", {})).status, 200);
  assert.equal((await request("/transactions/summary")).body.data.salesTotal, "2.5");
  assert.equal(await stock(first.variantId), "1");

  assert.equal((await request("/products/" + first.productId, "PATCH", { name: "Updated catalogue name" })).status, 200);
  assert.equal((await request(`/products/${first.productId}/variants/${first.variantId}`, "PATCH", {
    sku: "NEW-SKU", sellingPrice: "11.01",
  })).status, 200);
  const savedItems = (await request(receiptPath)).body.data.items;
  const snapshot = savedItems.find((item: { variantId: string }) => item.variantId === first.variantId);
  assert.equal(snapshot.productName, "Product MONEY-FIRST");
  assert.equal(snapshot.sku, "MONEY-FIRST");
  assert.equal(snapshot.unitPrice, "10.27");
  assert.equal(snapshot.taxRate, "9");
  assert.equal(snapshot.taxName, "Manual tax");
  assert.equal((await request("/products/" + first.productId, "DELETE")).status, 200);
  assert.equal((await request(salePath + "/cancel", "POST", {})).status, 200);
  assert.equal((await request(salePath + "/cancel", "POST", {})).status, 409);
  assert.equal(await stock(first.variantId), "1.125");
  assert.equal((await request(receiptPath + "/cancel", "POST", {})).status, 200);
  assert.equal(await stock(first.variantId), "0");
  assert.equal(await stock(second.variantId), "0");
  const movements = await prisma.stockMovement.findMany({ where: { businessId }, orderBy: { position: "asc" } });
  assert.deepEqual(movements.filter(row => row.variantId === first.variantId).map(row => row.type),
    ["PURCHASE", "SALE", "SALE_RETURN", "PURCHASE_RETURN"]);
  assert.deepEqual(movements.filter(row => row.variantId === first.variantId).map(row => row.balanceAfter.toString()),
    ["1.125", "1", "1.125", "0"]);
  assert.deepEqual((await request("/transactions/summary")).body.data, { salesTotal: "0", purchaseTotal: "0" });
});

test("commerce prevents concurrent number collisions and overselling across separate invoices", async t => {
  const send = await start(t);
  const { token } = await signedIn(send, "commerce-concurrency");
  const { id: businessId, request } = await catalogueBusiness(send, token, "Commerce concurrency", "RETAIL");
  const { variantId } = await transactionVariant(request, "CONCURRENT-SALE", "5");
  const payload = {
    date: transactionDate, items: [{ variantId, quantity: "4", unitPrice: "100" }],
  };
  const duplicateRequests = await Promise.all([
    request("/sales", "POST", { ...payload, number: "SALE-001" }),
    request("/sales", "POST", { ...payload, number: "SALE-001" }),
  ]);
  assert.deepEqual(duplicateRequests.map(result => result.status).sort(), [201, 409]);
  const successful = duplicateRequests.find(result => result.status === 201)!;
  const generated = await Promise.all([request("/sales", "POST", payload), request("/sales", "POST", payload)]);
  assert.ok(generated.every(result => result.status === 201));
  assert.notEqual(generated[0].body.data.number, generated[1].body.data.number);
  const firstPath = "/sales/" + successful.body.data.id;
  const secondPath = "/sales/" + generated[0].body.data.id;
  const posts = await Promise.all(
    [firstPath, secondPath].map(path => request(path + "/post", "POST", {}))
  );
  assert.deepEqual(posts.map(result => result.status).sort(), [200, 409]);
  const final = await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } });
  assert.equal(final.currentStock.toString(), "1");
  assert.equal(await prisma.stockMovement.count({ where: { businessId, type: "SALE" } }), 1);
  const documents = await Promise.all([request(firstPath), request(secondPath)]);
  assert.deepEqual(documents.map(result => result.body.data.status).sort(), ["DRAFT", "POSTED"]);
});

test("commerce rolls back earlier line effects on failed posting and failed cancellation", async t => {
  const send = await start(t);
  const { token } = await signedIn(send, "commerce-rollback");
  const { id: businessId, request } = await catalogueBusiness(send, token, "Commerce rollback", "RETAIL");
  const variants = await Promise.all([transactionVariant(request, "ROLL-A"), transactionVariant(request, "ROLL-B")]);
  const [first, last] = variants.map(item => item.variantId).sort();
  const supplierId = await transactionContact(request, "suppliers", "Rollback supplier");
  const lines = [first, last].map(variantId => ({ variantId, quantity: "5", unitPrice: "10" }));
  const receipt = await request("/purchases", "POST", { date: transactionDate, supplierId, items: lines });
  assert.equal(receipt.status, 201);
  const receiptPath = "/purchases/" + receipt.body.data.id;
  assert.equal((await request(receiptPath + "/post", "POST", {})).status, 200);
  const overdraw = await request("/sales", "POST", {
    date: transactionDate, items: [lines[0], { ...lines[1], quantity: "6" }],
  });
  assert.equal(overdraw.status, 201);
  const failedSalePath = "/sales/" + overdraw.body.data.id;
  assert.equal((await request(failedSalePath + "/post", "POST", {})).status, 409);
  assert.equal((await request(failedSalePath)).body.data.status, "DRAFT");
  assert.equal(await prisma.stockMovement.count({ where: { businessId, type: "SALE" } }), 0);
  const oneSale = await request("/sales", "POST", { date: transactionDate, items: [{ ...lines[1], quantity: "1" }] });
  assert.equal(oneSale.status, 201);
  assert.equal((await request(`/sales/${oneSale.body.data.id}/post`, "POST", {})).status, 200);
  assert.equal((await request(receiptPath + "/cancel", "POST", {})).status, 409);
  assert.equal((await request(receiptPath)).body.data.status, "POSTED");
  assert.equal(await prisma.stockMovement.count({ where: { businessId, type: "PURCHASE_RETURN" } }), 0);
  const balance = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id } })).currentStock.toString();
  assert.equal(await balance(first), "5");
  assert.equal(await balance(last), "4");
});

test("catalogue creates retail defaults and clothing variants, with business-scoped SKUs and normalized combinations", async t => {
  const send = await start(t);
  const { token } = await signedIn(send, "catalogue-owner");
  const clothing = await catalogueBusiness(send, token, "Catalogue clothing");
  const retail = await catalogueBusiness(send, token, "Catalogue retail", "RETAIL");
  const createdCategory = await clothing.request("/categories", "POST", { name: "Everyday wear" });
  assert.equal(createdCategory.status, 201);
  const categoryId = createdCategory.body.data.id;
  assert.equal((await clothing.request("/categories/" + categoryId, "PATCH", { name: "Shirts" })).status, 200);
  const product = { name: "Cotton Shirt", categoryId, unit: "piece" };
  const shirt = { sku: "SHIRT-01", size: "Small", color: "Navy", purchaseCost: "175.50", sellingPrice: "250.25" };
  const created = await clothing.request("/products", "POST", {
    ...product, variants: [shirt, { ...shirt, sku: "SHIRT-02", size: "Medium" }],
  });
  assert.equal(created.status, 201);
  const { id, variants } = created.body.data;
  assert.equal(variants.length, 2);
  assert.equal(Number(variants.find((variant: { sku: string }) => variant.sku === shirt.sku).purchaseCost), 175.5);
  const detail = await clothing.request("/products/" + id);
  assert.equal(detail.body.data.category.name, "Shirts");
  const search = await clothing.request("/products?q=Cotton&page=1&pageSize=1&categoryId=" + categoryId);
  assert.equal(search.status, 200);
  assert.equal(search.body.pagination.total, 1);
  assert.equal((await clothing.request("/products?q=Mismatch")).body.pagination.total, 0);

  const variantPath = `/products/${id}/variants`;
  assert.equal((await clothing.request(variantPath, "POST", {
    ...shirt, sku: "SHIRT-03", size: " SMALL ", color: " navy ",
  })).status, 409);
  assert.equal((await clothing.request("/products", "POST", {
    name: "Other shirt", unit: "piece", variants: [{ ...shirt, sku: " shirt-01 " }],
  })).status, 409);
  const accessory = await retail.request("/products", "POST", {
    name: "Retail accessory", unit: "piece", variants: [{ sku: shirt.sku, sellingPrice: "100" }],
  });
  assert.equal(accessory.status, 201);
  assert.equal(accessory.body.data.variants.length, 1);
  assert.equal(accessory.body.data.variants[0].size, null);
  assert.equal(accessory.body.data.variants[0].color, null);
  assert.equal((await clothing.request(variantPath, "POST", {
    ...shirt, sku: "SHIRT-03", size: "Large",
  })).status, 201);
  assert.equal((await clothing.request(`${variantPath}/${variants[0].id}`, "PATCH", {
    currentStock: 500,
  })).status, 400);
  const archivedProduct = await clothing.request("/products/" + id, "DELETE");
  assert.equal(archivedProduct.status, 200);
  assert.equal(archivedProduct.body.data.active, false);
  const archivedCategory = await clothing.request("/categories/" + categoryId, "DELETE");
  assert.equal(archivedCategory.status, 200);
  assert.equal(archivedCategory.body.data.active, false);
  assert.equal((await clothing.request("/products?active=false")).body.pagination.total, 1);
});

test("catalogue isolates tenants and restricts manager and cost access by role", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "catalogue-roles-owner");
  const staff = await signedIn(send, "catalogue-roles-member");
  const main = await catalogueBusiness(send, owner.token, "Catalogue secured", "RETAIL");
  const other = await catalogueBusiness(send, owner.token, "Catalogue separated", "RETAIL");
  const category = await main.request("/categories", "POST", { name: "Tenant category" });
  assert.equal(category.status, 201);
  const categoryId = category.body.data.id;
  const profile = {
    name: "Private item", unit: "piece", categoryId, variants: [
      { sku: "PRIVATE-01", purchaseCost: "55.15", sellingPrice: "70.50" },
    ],
  };
  const created = await main.request("/products", "POST", profile);
  assert.equal(created.status, 201);
  const { id, variants } = created.body.data;
  const itemPath = "/products/" + id;
  assert.equal((await other.request(itemPath)).status, 404);
  assert.equal((await other.request(itemPath, "PATCH", { name: "Cross tenant update" })).status, 404);
  assert.equal((await other.request("/products", "POST", profile)).status, 404);
  await assert.rejects(() => prisma.product.create({
    data: { businessId: other.id, categoryId, name: "Rejected by tenant foreign key", unit: "piece" },
  }), { code: "P2003" });
  assert.equal((await other.request("/inventory/movements", "POST", {
    variantId: variants[0].id, type: "STOCK_IN", quantity: 1, reason: "Wrong tenant",
  })).status, 404);
  const request = catalogueRequest(send, staff.token, main.id);
  assert.equal((await request(itemPath)).status, 404);
  await prisma.businessMember.create({ data: { userId: staff.user.id, businessId: main.id, role: "ACCOUNTANT" } });
  const member = { userId_businessId: { userId: staff.user.id, businessId: main.id } };
  const received = await request(itemPath);
  assert.equal(received.status, 200);
  assert.equal(Number(received.body.data.variants[0].purchaseCost), 55.15);
  assert.equal((await request(itemPath, "PATCH", { name: "Accounting read only" })).status, 403);
  assert.equal((await request("/inventory/movements", "POST", {
    variantId: variants[0].id, type: "STOCK_IN", quantity: 1, reason: "Accounting read only",
  })).status, 403);
  await prisma.businessMember.update({ where: member, data: { role: "EMPLOYEE" } });
  for (const path of [itemPath, "/products", "/inventory"]) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.doesNotMatch(JSON.stringify(response.body.data), /"purchaseCost"/);
  }
  assert.equal((await request(itemPath, "PATCH", { name: "Renamed by staff" })).status, 200);
  assert.equal((await request(`${itemPath}/variants/${variants[0].id}`, "PATCH", { purchaseCost: "1" })).status, 403);
  assert.equal((await request("/inventory/movements", "POST", {
    variantId: variants[0].id, type: "STOCK_IN", quantity: 1, reason: "Counted on shelf",
  })).status, 201);
  await prisma.businessMember.update({ where: member, data: { role: "ADMIN" } });
  assert.equal((await request(`${itemPath}/variants/${variants[0].id}`, "PATCH", { purchaseCost: "58" })).status, 200);
});

test("inventory records stock and movements atomically and serializes concurrent deductions", async t => {
  const send = await start(t);
  const actor = await signedIn(send, "inventory-movements");
  const { request, id: businessId } = await catalogueBusiness(send, actor.token, "Inventory ledger", "RETAIL");
  const product = await request("/products", "POST", {
    name: "Stocked item", unit: "piece",
    variants: [{ sku: "STOCK-LDG", sellingPrice: "125", openingStock: 5, lowStockThreshold: 3 }],
  });
  assert.equal(product.status, 201);
  const [variant] = product.body.data.variants;
  assert.equal(Number(variant.currentStock), 5);
  const move = (type: string, quantity: number, reason: string) => request("/inventory/movements", "POST", {
    variantId: variant.id, type, quantity, reason,
  });
  const opening = await prisma.stockMovement.findFirstOrThrow({ where: { businessId, variantId: variant.id } });
  assert.equal(opening.type, "OPENING");
  assert.equal(Number(opening.quantity), 5);
  assert.equal(opening.createdById, actor.user.id);
  const forbidden = await move("STOCK_OUT", 6, "More than available");
  assert.equal(forbidden.status, 409);
  const deductions = await Promise.all([
    move("STOCK_OUT", 4, "Concurrent deduction A"),
    move("STOCK_OUT", 4, "Concurrent deduction B"),
  ]);
  assert.deepEqual(deductions.map(item => item.status).sort(), [201, 409]);
  assert.equal((await move("STOCK_IN", 2, "Found during count")).status, 201);
  assert.equal((await move("ADJUSTMENT", -1, "Reconciled count")).status, 201);
  const final = await prisma.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
  const movements = await prisma.stockMovement.findMany({ where: { businessId, variantId: variant.id } });
  assert.equal(Number(final.currentStock), 2);
  assert.equal(movements.length, 4);
  assert.equal(movements.reduce((sum, row) => sum + Number(row.quantity), 0), 2);
  assert.deepEqual(movements.map(row => [row.type, Number(row.balanceAfter)]).sort(), [
    ["ADJUSTMENT", 2], ["OPENING", 5], ["STOCK_IN", 3], ["STOCK_OUT", 1],
  ]);
  const history = await request("/inventory/movements?variantId=" + variant.id);
  assert.equal(history.status, 200);
  assert.equal(history.body.pagination.total, 4);
  const summary = await request("/inventory/summary");
  assert.equal(summary.status, 200);
  assert.equal(summary.body.data.productCount, 1);
  assert.equal(Number(summary.body.data.totalStock), 2);
  assert.equal(summary.body.data.lowStockCount, 1);
  const lowStock = await request("/inventory?lowStock=true");
  assert.equal(lowStock.status, 200);
  assert.equal(lowStock.body.pagination.total, 1);
  assert.equal(lowStock.body.data[0].id, variant.id);
});

test("inventory rolls back a multi-variant product and its opening movements after a late SKU collision", async t => {
  const send = await start(t);
  const { token } = await signedIn(send, "inventory-rollback");
  const { request, id: businessId } = await catalogueBusiness(send, token, "Inventory rollback");
  const reserved = await request("/products", "POST", {
    name: "Existing product", unit: "piece",
    variants: [{ sku: "ROLLBACK-EXISTS", size: "Medium", sellingPrice: "100" }],
  });
  assert.equal(reserved.status, 201);
  const beforeCount = await prisma.stockMovement.count({ where: { businessId } });
  const result = await request("/products", "POST", {
    name: "Must not persist", unit: "piece",
    variants: [
      { sku: "ROLLBACK-NEW", size: "Small", sellingPrice: "100", openingStock: 8 },
      { sku: "ROLLBACK-EXISTS", size: "Medium", sellingPrice: "125", openingStock: 1 },
    ],
  });
  assert.equal(result.status, 409);
  assert.equal(await prisma.product.count({ where: { businessId, name: "Must not persist" } }), 0);
  assert.equal(await prisma.productVariant.count({ where: { businessId } }), 1);
  assert.equal(await prisma.stockMovement.count({ where: { businessId } }), beforeCount);
});

test("businesses create an owner atomically and enforce tenant and role boundaries", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "business-owner");
  const other = await signedIn(send, "business-other");
  const request = (token: string, path = "", method = "GET", body?: object, origin = trusted) =>
    send("/businesses" + path, body, {
      method, headers: { cookie: "token=" + token, origin, "content-type": "application/json" },
    });
  const profile = { name: "Fixture " + runId, businessType: "RETAIL", email: "business@example.test" };
  assert.equal((await send("/businesses")).status, 401);
  assert.deepEqual((await request(owner.token)).body.data, []);
  assert.equal((await request(owner.token, "", "POST", profile, "https://example.test")).status, 403);
  assert.equal((await request(owner.token, "", "POST", { ...profile, role: "ADMIN" })).status, 400);
  assert.equal(await prisma.business.count({ where: { name: profile.name } }), 0);
  const created = await request(owner.token, "", "POST", profile);
  assert.equal(created.status, 201);
  const id: string = created.body.data.id;
  testBusinesses.add(id);
  const path = "/" + id;
  const membership = await prisma.businessMember.findUniqueOrThrow({
    where: { userId_businessId: { userId: owner.user.id, businessId: id } },
  });
  assert.equal(membership.role, "OWNER");
  assert.deepEqual((await request(owner.token)).body.data, [{ id, name: profile.name, businessType: "RETAIL", role: "OWNER" }]);
  assert.equal((await request(owner.token, path)).body.data.email, profile.email);
  assert.deepEqual((await request(other.token)).body.data, []);
  assert.equal((await request(other.token, path)).status, 404);
  assert.equal((await request(other.token, path, "PATCH", { name: "Forbidden change" })).status, 404);
  assert.equal((await request(other.token, path + "/members")).status, 404);

  await prisma.businessMember.create({ data: { businessId: id, userId: other.user.id, role: "EMPLOYEE" } });
  const membershipKey = { userId_businessId: { userId: other.user.id, businessId: id } };
  for (const role of ["EMPLOYEE", "ACCOUNTANT"] as const) {
    await prisma.businessMember.update({ where: membershipKey, data: { role } });
    assert.equal((await request(other.token, path)).body.data.role, role);
    assert.equal((await request(other.token, path, "PATCH", { name: "Forbidden change" })).status, 403);
    assert.equal((await request(other.token, path + "/members")).status, 403);
  }
  await prisma.businessMember.update({ where: membershipKey, data: { role: "ADMIN" } });
  assert.equal((await request(other.token, path, "PATCH", { businessType: "CLOTHING" })).body.data.businessType, "CLOTHING");
  const members = await request(other.token, path + "/members");
  assert.equal(members.status, 200);
  assert.deepEqual(members.body.data.map((member: { role: string }) => member.role), ["OWNER", "ADMIN"]);
  assert.deepEqual(Object.keys(members.body.data[0].user).sort(), ["email", "id", "name"]);
  assert.equal((await request(owner.token, path, "PATCH", { email: null })).body.data.email, null);
});

test("current user requires a valid cookie and returns only safe uncached user data", async t => {
  const send = await start(t);
  const { token, user } = await signedIn(send, "me");
  const current = await me(send, token);
  assert.equal(current.status, 200);
  assert.deepEqual(current.body, { success: true, data: user });
  assert.match(current.headers.get("cache-control") ?? "", /no-store/);
  assert.equal((await send("/auth/me")).status, 401);
});

test("session verification rejects invalid signatures, algorithms, lifetimes, audiences, issuers and claim shapes", async t => {
  const send = await start(t);
  const { claims } = await signedIn(send, "claims");
  const invalid = ["malformed", jwt.sign(claims, randomBytes(32)), jwt.sign(claims, secret, { algorithm: "HS384" })];
  for (const change of [
    { iss: "other" }, { aud: "other" }, { exp: 1 }, { sub: randomUUID() }, { jti: randomUUID() },
  ]) invalid.push(jwt.sign({ ...claims, ...change }, secret));
  for (const field of ["sub", "jti", "iat", "exp", "iss", "aud"]) {
    const partial = { ...claims };
    delete partial[field];
    invalid.push(jwt.sign(partial, secret, { noTimestamp: field === "iat" }));
  }
  for (const token of invalid) {
    const response = await me(send, token);
    assert.equal(response.status, 401);
    assert.ok(!JSON.stringify(response.body).includes(token));
  }
});

test("expired and revoked database sessions are refused even with a valid JWT", async t => {
  const send = await start(t);
  for (const state of ["expired", "revoked"]) {
    const { claims, token } = await signedIn(send, state);
    await prisma.session.update({
      where: { id: claims.jti },
      data: state === "expired" ? { expiresAt: new Date(Date.now() - 1000) } : { revokedAt: new Date() },
    });
    assert.equal((await me(send, token)).status, 401);
  }
});

test("logout clears its host-only cookie, revokes only the current session, and tolerates retries", async t => {
  const send = await start(t);
  const { token, account, claims } = await signedIn(send, "logout");
  const second = await send("/auth/login", account);
  const secondToken = /^token=([^;]+)/.exec(second.headers.get("set-cookie") ?? "")?.[1];
  assert.ok(secondToken && secondToken !== token);
  const response = await logout(send, token);
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie") ?? "";
  assert.ok(/^token=;/.test(cookie));
  for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) {
    assert.ok(cookie.split("; ").includes(attribute));
  }
  assert.ok(!cookie.toLowerCase().includes("domain="));
  const session = await prisma.session.findUniqueOrThrow({ where: { id: claims.jti } });
  assert.ok(session.revokedAt);
  assert.equal((await me(send, token)).status, 401);
  for (const stale of [token, "invalid", ""]) assert.equal((await logout(send, stale)).status, 200);
  assert.equal((await me(send, secondToken)).status, 200);
});

test("browser writes require an exact trusted origin or trusted Referer, and preflight works", async t => {
  const send = await start(t);
  const account = fixture("origin");
  for (const path of ["/auth/register", "/auth/login", "/auth/logout"]) {
    const untrusted: Record<string, string>[] = [
      {}, { origin: "null" }, { origin: "http://localhost:3001" },
      { origin: "https://example.test", referer: trusted },
    ];
    for (const headers of untrusted) {
      const response = await send(path, account, { headers: { ...headers, "content-type": "application/json" } });
      assert.equal(response.status, 403);
    }
  }
  const accepted = await send("/auth/register", account, {
    headers: { referer: trusted + "/register", "content-type": "application/json" },
  });
  assert.equal(accepted.status, 201);
  const preflight = await send("/auth/login", undefined, {
    method: "OPTIONS", headers: { origin: trusted, "access-control-request-method": "POST" },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), trusted);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
});

test("maintenance removes only scoped expired or revoked sessions and preserves active sessions", async t => {
  const send = await start(t);
  const { user, claims } = await signedIn(send, "cleanup");
  const { claims: outside } = await signedIn(send, "cleanup-other");
  const now = new Date();
  const expired = new Date(now.getTime() - 1000);
  const future = new Date(now.getTime() + 60000);
  const stale = await prisma.session.create({ data: { userId: user.id, expiresAt: expired } });
  const revoked = await prisma.session.create({ data: { userId: user.id, expiresAt: future, revokedAt: expired } });
  await prisma.session.update({ where: { id: outside.jti }, data: { expiresAt: expired } });
  const { cleanupSessions } = await import("../src/modules/auth/session.cleanup.js");
  await cleanupSessions(now, [user.id]);
  const ids = [claims.jti!, outside.jti!, stale.id, revoked.id];
  const survivors = await prisma.session.findMany({ where: { id: { in: ids } }, select: { id: true } });
  assert.deepEqual(survivors.map(row => row.id).sort(), [claims.jti, outside.jti].sort());
});

test("authentication maintenance removes expired temporary records and is idempotent", async t => {
  const send = await start(t);
  const owner = await signedIn(send, "maintenance-owner");
  const business = await catalogueBusiness(send, owner.token, "Maintenance fixture", "RETAIL");
  const past = new Date(Date.now() - 60_000);
  const future = new Date(Date.now() + 86_400_000);
  const tokenOld = await prisma.accountActionToken.create({ data: { userId: owner.user.id, kind: "VERIFY", tokenHash: randomUUID(), expiresAt: past } });
  const tokenLive = await prisma.accountActionToken.create({ data: { userId: owner.user.id, kind: "RESET", tokenHash: randomUUID(), expiresAt: future } });
  const invitationOld = await prisma.businessInvitation.create({ data: { businessId: business.id, invitedById: owner.user.id,
    email: fixture("expired-invite").email, role: "EMPLOYEE", tokenHash: randomUUID(), expiresAt: past } });
  const invitationLive = await prisma.businessInvitation.create({ data: { businessId: business.id, invitedById: owner.user.id,
    email: fixture("active-invite").email, role: "EMPLOYEE", tokenHash: randomUUID(), expiresAt: future } });
  const { cleanupAuthentication } = await import("../src/modules/auth/maintenance.js");
  const first = await cleanupAuthentication();
  assert.equal(first.skipped, false);
  assert.equal(await prisma.accountActionToken.count({ where: { id: tokenOld.id } }), 0);
  assert.equal(await prisma.businessInvitation.count({ where: { id: invitationOld.id } }), 0);
  assert.equal(await prisma.accountActionToken.count({ where: { id: tokenLive.id } }), 1);
  assert.equal(await prisma.businessInvitation.count({ where: { id: invitationLive.id } }), 1);
  const second = await cleanupAuthentication();
  assert.equal(second.tokens, 0);
  assert.equal(second.invitations, 0);
});

test("scheduled cleanup rejects missing or incorrect scheduler credentials", async t => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = randomBytes(32).toString("base64url");
  t.after(() => {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  });
  const send = await start(t);
  assert.equal((await send("/internal/auth-cleanup")).status, 401);
  assert.equal((await send("/internal/auth-cleanup", undefined,
    { headers: { Authorization: "Bearer incorrect" } })).status, 401);
  const valid = await send("/internal/auth-cleanup", undefined,
    { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal(valid.status, 200);
  assert.equal(valid.body.success, true);
});
