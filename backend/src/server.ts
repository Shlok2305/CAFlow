import "dotenv/config";
import { createApp } from "./app.js";
import { signingSecret } from "./modules/auth/session.js";
import { mailConfiguration } from "./modules/auth/mail.js";
import prisma from "./lib/prisma.js";
import { validateProduction, connectRateStore, closeRateStore } from "./security/production.js";

signingSecret();
mailConfiguration();
validateProduction();
await connectRateStore();

const port = process.env.PORT || 5000;
const app = createApp();
const server = process.env.VERCEL ? undefined : app.listen(port, () => {
  console.log("CAFlow backend listening", { port });
});
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  if (!server) return;
  const drained = new Promise<void>(resolve => server.close(() => resolve()));
  await Promise.race([drained, new Promise<void>(resolve => setTimeout(resolve, 10_000))]);
  server.closeAllConnections();
  await Promise.allSettled([prisma.$disconnect(), closeRateStore()]);
}
if (server) {
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

export default app;
