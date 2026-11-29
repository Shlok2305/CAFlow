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
  return async (path: string, input?: object) => {
    const response = await fetch(origin + path, {
      method: input ? "POST" : "GET",
      headers: input ? { "content-type": "application/json" } : {},
      body: input ? JSON.stringify(input) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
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
  for (const attribute of ["HttpOnly","Secure","SameSite=Lax","Max-Age=3600","Path=/"]) {
    assert.ok(cookie.split("; ").includes(attribute), `Missing cookie attribute ${attribute}`);
  }
  const token = /^token=([^;]+)/.exec(cookie)?.[1];
  assert.ok(token);
  const claims = jwt.verify(token, secret, { algorithms: ["HS256"] });
  assert.ok(typeof claims === "object" && claims.exp && claims.iat);
  assert.equal(claims.sub, registration.body.data.id);
  assert.equal(claims.exp - claims.iat, 3600);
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
});

test("API and database health respond through the actual application", async t => {
  const send = await start(t);
  for (const path of ["/health","/db-health"]) {
    const response = await send(path);
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
  }
});
