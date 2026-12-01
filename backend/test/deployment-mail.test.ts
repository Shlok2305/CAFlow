import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { mailConfiguration, sendAccountMail, sendInvitationMail } from "../src/modules/auth/mail.js";
import { connectRateStore, rateStoreReady, validateProduction } from "../src/security/production.js";

test("Brevo transport is backend-only and fails with a safe error", async t => {
  const keys = ["NODE_ENV", "MAIL_MODE", "MAIL_FROM", "BREVO_API_KEY", "FRONTEND_URL"] as const;
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  process.env.NODE_ENV = "production";
  process.env.MAIL_MODE = "brevo";
  process.env.MAIL_FROM = "test@example.test";
  process.env.BREVO_API_KEY = "synthetic-test-key";
  process.env.FRONTEND_URL = "https://staging.example.test";
  assert.equal(mailConfiguration().mode, "brevo");

  const requests: { url: string; options?: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, options?: RequestInit) => {
    requests.push({ url: String(url), options });
    return new Response(null, { status: 201 });
  });
  await sendAccountMail("recipient@example.test", "verify", "synthetic-token");
  await sendAccountMail("recipient@example.test", "reset", "synthetic-token");
  await sendAccountMail("recipient@example.test", "changed");
  await sendInvitationMail("recipient@example.test", "Synthetic Store", "synthetic-token");
  assert.equal(requests.length, 4);
  assert.ok(requests.every(request => request.url === "https://api.brevo.com/v3/smtp/email"));
  assert.ok(requests.every(request => request.options?.headers &&
    (request.options.headers as Record<string, string>)["api-key"] === "synthetic-test-key"));
  assert.ok(String(requests[0]?.options?.body).includes("https://staging.example.test/verify-email#token="));

  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () => new Response("provider diagnostic", { status: 429 }));
  await assert.rejects(sendAccountMail("recipient@example.test", "verify", "synthetic-token"),
    error => error instanceof Error && error.message === "Email delivery unavailable");

  delete process.env.BREVO_API_KEY;
  assert.throws(() => mailConfiguration(), /Configure SMTP or Brevo HTTPS transport/);
});

test("Vercel production configuration requires pooled TLS, Redis TLS and mock AI", t => {
  const keys = ["NODE_ENV", "VERCEL", "MAIL_MODE", "MAIL_FROM", "BREVO_API_KEY", "FRONTEND_URL",
    "DATABASE_URL", "REDIS_URL", "JWT_SECRET", "TRUST_PROXY_HOPS", "AI_PROVIDER",
    "GEMINI_API_KEY", "AI_SYNTHETIC_DATA_VERIFIED", "CRON_SECRET"] as const;
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });
  Object.assign(process.env, {
    NODE_ENV: "production", VERCEL: "1", MAIL_MODE: "brevo", MAIL_FROM: "test@example.test",
    BREVO_API_KEY: "synthetic-key", FRONTEND_URL: "https://staging.example.test",
    DATABASE_URL: "postgresql://test:synthetic@ep-fixture-pooler.region.aws.neon.tech/caflow_staging?sslmode=require",
    REDIS_URL: "rediss://test:synthetic@fixture.upstash.io:6379",
    JWT_SECRET: randomBytes(32).toString("hex"), TRUST_PROXY_HOPS: "1",
    AI_PROVIDER: "mock", AI_SYNTHETIC_DATA_VERIFIED: "false",
    CRON_SECRET: randomBytes(32).toString("base64url"),
  });
  delete process.env.GEMINI_API_KEY;
  assert.doesNotThrow(() => validateProduction());
  process.env.REDIS_URL = "redis://fixture:6379";
  assert.throws(() => validateProduction());
  process.env.REDIS_URL = "rediss://test:synthetic@fixture.upstash.io:6379";
  process.env.AI_PROVIDER = "gemini";
  assert.throws(() => validateProduction());
  process.env.AI_PROVIDER = "mock";
  process.env.CRON_SECRET = "x".repeat(43);
  assert.throws(() => validateProduction());
});

test("unavailable shared Redis never becomes an in-memory production limiter", async t => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousRedis = process.env.REDIS_URL;
  t.after(() => {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousRedis === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = previousRedis;
  });
  t.mock.method(console, "error", () => {});
  process.env.NODE_ENV = "production";
  process.env.REDIS_URL = "redis://127.0.0.1:1";
  await assert.rejects(connectRateStore());
  assert.equal(rateStoreReady(), false);
});
