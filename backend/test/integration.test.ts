import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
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
  process.env.JWT_SECRET = secret;
  process.env.NODE_ENV = "production";
  process.env.FRONTEND_URL = "http://localhost:3000";

  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const { rows: [target] } = await client.query(
      "SELECT current_database() = 'caflow_test' AND current_schema() = 'public' " +
      "AND (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') AS verified"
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
  if (!prisma) return;
  try {
    await prisma.business.deleteMany({ where: { id: { in: [...testBusinesses] } } });
    const where = { email: { in: [...emails] } };
    await prisma.user.deleteMany({ where });
    assert.equal(await prisma.user.count({ where }), 0, "Synthetic fixture cleanup failed");
  } finally {
    await prisma.$disconnect();
  }
});

async function start(t: TestContext) {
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
    return { status: response.status, body: response.status === 204 ? null : await response.json(), headers: response.headers };
  };
}

test("registration persists a normalized account and bcrypt hash, returns safe fields and rejects duplicates", async t => {
  const send = await start(t);
  const account = fixture("registration");
  const result = await send("/auth/register", { ...account, email: " " + account.email.toUpperCase() + " " });
  assert.equal(result.status, 201);
  assert.deepEqual(Object.keys(result.body.data).sort(), ["createdAt","email","id","name"]);
  const row = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
  assert.equal(row.id, result.body.data.id);
  assert.ok(row.password !== password && await bcrypt.compare(password, row.password));
  assert.ok(!(await bcrypt.compare(password.trim(), row.password)));
  assert.ok(!JSON.stringify(result.body).includes(row.password));
  assert.equal((await send("/auth/register", account)).status, 409);
});

test("concurrent registration preserves database uniqueness", async t => {
  const send = await start(t);
  const account = fixture("concurrent");
  const results = await Promise.all([send("/auth/register", account), send("/auth/register", account)]);
  assert.deepEqual(results.map(result => result.status).sort(), [201,409]);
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
  assert.equal(claims.sub, registration.body.data.id);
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
  return { account, token, claims, user: registration.body.data };
}

const me = (send: Send, token: string) =>
  send("/auth/me", undefined, { headers: { cookie: "token=" + token } });
const logout = (send: Send, token: string) =>
  send("/auth/logout", {}, { headers: { origin: trusted, cookie: "token=" + token } });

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
