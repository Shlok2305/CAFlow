import { createClient } from "redis";
import { RedisStore } from "rate-limit-redis";
import { signingSecret } from "../modules/auth/session.js";
import { mailConfiguration } from "../modules/auth/mail.js";
import { frontendOrigin } from "../middleware/trustedOrigin.js";

let client: ReturnType<typeof createClient> | undefined;
export function validateProduction() {
  signingSecret(); mailConfiguration(); frontendOrigin();
  if (process.env.NODE_ENV !== "production") return;
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!url.password || !url.hostname || !["postgres:", "postgresql:"].includes(url.protocol) ||
    !process.env.REDIS_URL || !process.env.TRUST_PROXY_HOPS ||
    !Number.isInteger(Number(process.env.TRUST_PROXY_HOPS)) || Number(process.env.TRUST_PROXY_HOPS) < 1 ||
    !frontendOrigin().startsWith("https://") || process.env.AI_SYNTHETIC_DATA_VERIFIED === "true") {
    throw new Error("Production database, Redis, HTTPS origin, proxy and AI settings are required.");
  }
}

export async function connectRateStore() {
  if (process.env.NODE_ENV !== "production") return;
  client = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 5000,
    reconnectStrategy: retries => retries >= 2 ? new Error("Redis unavailable") : 500 } });
  client.on("error", () => console.error("Redis rate store connection error"));
  await client.connect();
  await client.ping();
}

export function rateStore(prefix: string) {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (testUrl && process.env.CAFLOW_INTEGRATION_TEST === "true") {
    const url = new URL(testUrl);
    if (url.pathname === "/caflow_test" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && process.env.DATABASE_URL === testUrl) return undefined;
  }
  if (process.env.NODE_ENV !== "production") return undefined;
  if (!client?.isReady) throw new Error("Production rate store is unavailable");
  return new RedisStore({ sendCommand: (...args: string[]) => client!.sendCommand(args), prefix: `caflow:limit:${prefix}:` });
}

export async function closeRateStore() { if (client?.isOpen) await client.quit(); }
