import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import { signingSecret } from "../modules/auth/session.js";
import { mailConfiguration } from "../modules/auth/mail.js";
import { frontendOrigin } from "../middleware/trustedOrigin.js";

function newRateClient() {
  return createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 5000,
    reconnectStrategy: (retries: number) => retries >= 2 ? new Error("Redis unavailable") : 500 } });
}
let client: ReturnType<typeof newRateClient> | undefined;
let connecting: Promise<void> | undefined;
export function validateProduction() {
  signingSecret(); mailConfiguration(); frontendOrigin();
  if (process.env.NODE_ENV !== "production") return;
  let url: URL;
  try { url = new URL(process.env.DATABASE_URL ?? ""); }
  catch { throw new Error("Invalid production database configuration."); }
  const hosted = !!process.env.VERCEL;
  const hostedInvalid = hosted && (
    !url.hostname.endsWith(".neon.tech") || !url.hostname.includes("-pooler.") ||
    url.searchParams.get("sslmode") !== "require" ||
    process.env.AI_PROVIDER !== "mock" || !!process.env.GEMINI_API_KEY ||
    !process.env.CRON_SECRET || process.env.CRON_SECRET.length < 43 ||
    new Set(process.env.CRON_SECRET).size < 8
  );
  if (!url.password || !url.hostname || !["postgres:", "postgresql:"].includes(url.protocol) ||
    !process.env.REDIS_URL || (hosted && !process.env.REDIS_URL.startsWith("rediss://")) ||
    !process.env.TRUST_PROXY_HOPS ||
    !Number.isInteger(Number(process.env.TRUST_PROXY_HOPS)) || Number(process.env.TRUST_PROXY_HOPS) < 1 ||
    !frontendOrigin().startsWith("https://") || process.env.AI_SYNTHETIC_DATA_VERIFIED === "true" ||
    hostedInvalid) {
    throw new Error("Production database, Redis, HTTPS origin, proxy and AI settings are required.");
  }
}

export async function connectRateStore() {
  if (process.env.NODE_ENV !== "production") return;
  if (client?.isReady) return;
  if (connecting) return connecting;
  connecting = (async () => {
    if (client?.isOpen) await client.disconnect();
    const next = newRateClient();
    next.on("error", () => console.error("Redis rate store connection error"));
    try {
      await next.connect();
      await next.ping();
      client = next;
    } catch (error) {
      if (next.isOpen) await next.disconnect();
      throw error;
    }
  })().finally(() => { connecting = undefined; });
  return connecting;
}

function guardedIntegrationTest() {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl || process.env.CAFLOW_INTEGRATION_TEST !== "true") return false;
  const url = new URL(testUrl);
  return url.pathname === "/caflow_test" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    && process.env.DATABASE_URL === testUrl;
}

export function rateStoreReady() {
  return process.env.NODE_ENV !== "production" || guardedIntegrationTest() || !!client?.isReady;
}

export function rateStore(prefix: string) {
  if (guardedIntegrationTest()) return undefined;
  if (process.env.NODE_ENV !== "production") return undefined;
  if (!client?.isReady) throw new Error("Production rate store is unavailable");
  return new RedisStore({ sendCommand: (...args: string[]) => client!.sendCommand(args), prefix: `caflow:limit:${prefix}:` });
}

export async function closeRateStore() { if (client?.isOpen) await client.quit(); }
