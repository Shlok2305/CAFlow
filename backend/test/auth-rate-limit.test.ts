import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import express from "express";
import { MemoryStore } from "express-rate-limit";
import { errorHandler } from "../src/middleware/errorHandler.js";
import { createAuthRateLimiters } from "../src/middleware/rateLimiter.js";
import { createAuthRouter } from "../src/modules/auth/auth.routes.js";
import { loginSchema, registerSchema } from "../src/modules/auth/auth.validation.js";

const registrationBody = {
  name: "Test User",
  email: "test@example.test",
  password: "Example123",
};
const loginBody = { email: registrationBody.email, password: registrationBody.password };
const user = {
  id: "test-user",
  name: registrationBody.name,
  email: registrationBody.email,
  createdAt: "2026-01-01T00:00:00.000Z",
};
const registrationSuccess = { success: true, message: "User registered successfully", data: user };
const loginSuccess = { success: true, message: "Login successful", data: user };
const registrationLimited = "Too many registration attempts. Please try again later.";
const loginLimited = "Too many login attempts. Please try again later.";
const accountLimited = "Too many account requests. Please try again later.";
const authPath = "/api/v1/auth";

test("recovery requests have their own bounded allowance", async t => {
  const { address } = await createFixture(t);
  for (let i = 0; i < 10; i++) assert.equal((await post(address, "forgot-password", { email: "person@example.test" })).status, 200);
  assertLimited(await post(address, "forgot-password", { email: "person@example.test" }), accountLimited, { limit: 10, windowSeconds: 900 });
});

async function createFixture(t: TestContext, registrationWindowMs?: number) {
  const app = express();
  const registrationStore = new MemoryStore();
  const loginStore = new MemoryStore();
  t.after(() => {
    registrationStore.shutdown();
    loginStore.shutdown();
  });
  const registration = { store: registrationStore };
  const limiters = createAuthRateLimiters({
    registration: registrationWindowMs === undefined
      ? registration
      : { ...registration, windowMs: registrationWindowMs },
    login: { store: loginStore },
  });
  const calls = { register: 0, login: 0 };

  app.use(express.json());
  app.get("/api/v1/health", (_req, res) => {
    res.json({ success: true, message: "CAFlow backend is running!" });
  });
  app.use(authPath, createAuthRouter({
    authenticate: (_req, _res, next) => next(),
    me: (_req, res) => res.sendStatus(501),
    updateProfile: (_req, res) => res.sendStatus(501),
    logout: (_req, res) => res.sendStatus(501),
    resendVerification: (_req, res) => res.sendStatus(501),
    forgotPassword: (_req, res) => res.json({ success: true }),
    verifyEmail: (_req, res) => res.sendStatus(501),
    resetPassword: (_req, res) => res.sendStatus(501),
    changePassword: (_req, res) => res.sendStatus(501),
    register: (req, res) => {
      calls.register++;
      registerSchema.parse(req.body);
      res.status(201).json(registrationSuccess);
    },
    login: (req, res) => {
      calls.login++;
      const { email } = loginSchema.parse(req.body);
      if (email === "rejected@example.test") {
        res.status(401).json({ success: false, message: "Invalid email or password" });
        return;
      }
      res.json(loginSuccess);
    },
  }, limiters));
  app.use(errorHandler);

  // Each listener serves the same app and stores but receives real loopback peers.
  async function listen(host: "127.0.0.1" | "::1") {
    const server = app.listen(0, host);
    await once(server, "listening");
    t.after(() => new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    }));
    const { port } = server.address() as AddressInfo;
    return host === "::1" ? `http://[::1]:${port}` : `http://${host}:${port}`;
  }

  const address = await listen("127.0.0.1");
  return { address, calls, listen };
}

async function post(address: string, route: "register" | "login" | "forgot-password", body: object, headers?: HeadersInit) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Content-Type", "application/json");
  requestHeaders.set("Origin", "http://localhost:3000");
  const response = await fetch(`${address}${authPath}/${route}`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  return { status: response.status, headers: response.headers, body: await response.json() };
}

function assertLimited(
  response: Awaited<ReturnType<typeof post>>,
  message: string,
  policy: { limit: number; windowSeconds: number }
) {
  assert.equal(response.status, 429);
  assert.deepEqual(response.body, { success: false, message });
  assert.equal(response.headers.get("ratelimit-policy"), `${policy.limit};w=${policy.windowSeconds}`);
  assert.match(response.headers.get("ratelimit") ?? "", /remaining=0/);
  const retryAfter = response.headers.get("retry-after") ?? "";
  assert.match(retryAfter, /^[1-9]\d*$/);
  assert.ok(Number(retryAfter) <= policy.windowSeconds);
  for (const legacyHeader of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset"]) {
    assert.equal(response.headers.has(legacyHeader), false);
  }
}

test("registration allows five requests and returns a safe 429 before the sixth handler call", async (t) => {
  const { address, calls } = await createFixture(t);
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await post(address, "register", registrationBody);
    assert.equal(response.status, 201);
    assert.deepEqual(response.body, registrationSuccess);
    assert.equal(response.headers.get("ratelimit-policy"), "5;w=3600");
  }
  assertLimited(await post(address, "register", registrationBody), registrationLimited, {
    limit: 5, windowSeconds: 3600,
  });
  assert.equal(calls.register, 5);
});

test("registration counts requests that fail the real Zod schema", async (t) => {
  const { address, calls } = await createFixture(t);
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await post(address, "register", {});
    assert.equal(response.status, 400);
    assert.equal(response.body.message, "Validation failed");
  }
  assert.equal((await post(address, "register", registrationBody)).status, 429);
  assert.equal(calls.register, 5);
});

test("registration allows requests again after the configured window elapses", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const windowMs = 1_000;
  const { address, calls } = await createFixture(t, windowMs);
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await post(address, "register", registrationBody)).status, 201);
  }
  assert.equal((await post(address, "register", registrationBody)).status, 429);
  t.mock.timers.tick(windowMs);
  const reset = await post(address, "register", registrationBody);
  assert.equal(reset.status, 201);
  assert.match(reset.headers.get("ratelimit") ?? "", /remaining=4/);
  assert.equal(calls.register, 6);
});

test("login counts successful and failed credentials and blocks the eleventh handler call", async (t) => {
  const { address, calls } = await createFixture(t);
  const accepted = await post(address, "login", loginBody);
  assert.equal(accepted.status, 200);
  assert.deepEqual(accepted.body, loginSuccess);
  assert.equal(accepted.headers.get("ratelimit-policy"), "10;w=900");
  for (let attempt = 0; attempt < 9; attempt++) {
    const rejected = await post(address, "login", { ...loginBody, email: "rejected@example.test" });
    assert.equal(rejected.status, 401);
  }
  assertLimited(await post(address, "login", loginBody), loginLimited, {
    limit: 10, windowSeconds: 900,
  });
  assert.equal(calls.login, 10);
});

test("registration and login each keep their full allowance when the other route is blocked", async (t) => {
  for (const routes of [["register", "login"], ["login", "register"]] as const) {
    const { address, calls } = await createFixture(t);
    for (const route of routes) {
      const policy = route === "register"
        ? { limit: 5, status: 201, body: registrationBody }
        : { limit: 10, status: 200, body: loginBody };
      for (let attempt = 0; attempt < policy.limit; attempt++) {
        assert.equal((await post(address, route, policy.body)).status, policy.status);
      }
      assert.equal((await post(address, route, policy.body)).status, 429);
    }
    assert.deepEqual(calls, { register: 5, login: 10 });
  }
});

test("real IPv4 and IPv6 loopback clients have independent allowances", async (t) => {
  const { address: ipv4, calls, listen } = await createFixture(t);
  const ipv6 = await listen("::1");
  for (const address of [ipv4, ipv6]) {
    for (let attempt = 0; attempt < 5; attempt++) {
      assert.equal((await post(address, "register", registrationBody)).status, 201);
    }
    assert.equal((await post(address, "register", registrationBody)).status, 429);
  }
  assert.equal(calls.register, 10);
});

test("untrusted forwarding headers do not affect the direct client allowance", async (t) => {
  const { address, calls } = await createFixture(t);
  // Keep the library's proxy diagnostic enabled and capture its expected test output.
  const errorLog = t.mock.method(console, "error", () => {});
  for (let attempt = 0; attempt < 6; attempt++) {
    const response = await post(address, "register", registrationBody, {
      "X-Forwarded-For": `192.0.2.${attempt + 1}`,
    });
    assert.equal(response.status, attempt < 5 ? 201 : 429);
  }
  assert.equal(calls.register, 5);
  assert.equal(errorLog.mock.callCount(), 1);
});

test("health requests stay available without authentication rate-limit headers", async (t) => {
  const { address } = await createFixture(t);
  for (let attempt = 0; attempt < 6; attempt++) {
    await post(address, "register", registrationBody);
  }
  const response = await fetch(`${address}/api/v1/health`, { signal: AbortSignal.timeout(5_000) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, message: "CAFlow backend is running!" });
  assert.equal(response.headers.has("ratelimit"), false);
});

test("a new router and stores start with an unused allowance", async (t) => {
  const first = await createFixture(t);
  for (let attempt = 0; attempt < 5; attempt++) {
    await post(first.address, "register", registrationBody);
  }
  assert.equal((await post(first.address, "register", registrationBody)).status, 429);
  const fresh = await createFixture(t);
  const response = await post(fresh.address, "register", registrationBody);
  assert.equal(response.status, 201);
  assert.match(response.headers.get("ratelimit") ?? "", /remaining=4/);
  assert.equal(fresh.calls.register, 1);
});
