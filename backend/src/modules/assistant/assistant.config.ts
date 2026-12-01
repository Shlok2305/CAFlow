import { z } from "zod";

const positive = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const config = z.object({
  AI_ENABLED: z.enum(["true", "false"]).default("true"),
  AI_PROVIDER: z.enum(["mock", "gemini"]).default("mock"),
  GEMINI_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  AI_MAX_REQUESTS_PER_MINUTE: positive(10),
  AI_MAX_REQUESTS_PER_DAY: positive(400),
  AI_MAX_OUTPUT_TOKENS: positive(2048),
  AI_MAX_TOOL_ROUNDS: positive(3),
  AI_MAX_HISTORY_MESSAGES: positive(10),
}).parse(process.env);

export const aiConfig = config;
export function geminiAllowed() {
  if (config.AI_PROVIDER !== "gemini") return false;
  let database: URL;
  try { database = new URL(process.env.DATABASE_URL ?? ""); } catch { return false; }
  return process.env.NODE_ENV !== "production" && process.env.AI_SYNTHETIC_DATA_VERIFIED === "true"
    && database.pathname === "/caflow_test"
    && ["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)
    && !!process.env.GEMINI_API_KEY;
}
