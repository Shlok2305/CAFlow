import { rateLimit, type Options } from "express-rate-limit";
import { rateStore } from "../security/production.js";

const MINUTE_MS = 60_000;

type LimiterOverrides = Partial<Pick<Options, "windowMs" | "store">>;

// MemoryStore counters reset on restart and are local to each backend instance.
// IP limits alone cannot fully address distributed or account-targeted abuse.
// Review trusted proxy configuration and shared storage before production deployment.
export function createAuthRateLimiters(
  overrides: {
    registration?: LimiterOverrides;
    login?: LimiterOverrides;
    account?: LimiterOverrides;
  } = {}
) {
  const commonOptions = {
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
  } as const;

  return {
    registration: rateLimit({
      ...commonOptions,
      windowMs: 60 * MINUTE_MS,
      limit: 5,
      message: {
        success: false,
        message: "Too many registration attempts. Please try again later.",
      },
      ...overrides.registration,
      store: overrides.registration?.store ?? rateStore("registration"),
    }),
    login: rateLimit({
      ...commonOptions,
      windowMs: 15 * MINUTE_MS,
      limit: 10,
      message: {
        success: false,
        message: "Too many login attempts. Please try again later.",
      },
      ...overrides.login,
      store: overrides.login?.store ?? rateStore("login"),
    }),
    account: rateLimit({
      ...commonOptions,
      windowMs: 15 * MINUTE_MS,
      limit: 10,
      message: { success: false, message: "Too many account requests. Please try again later." },
      ...overrides.account,
      store: overrides.account?.store ?? rateStore("account"),
    }),
  };
}
