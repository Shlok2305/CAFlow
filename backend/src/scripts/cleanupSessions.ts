import prisma from "../lib/prisma.js";
import { cleanupSessions } from "../modules/auth/session.cleanup.js";

try {
  const { count } = await cleanupSessions();
  console.log("Eligible sessions removed", { count });
} catch {
  console.error("Session cleanup failed");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
