import prisma from "../lib/prisma.js";
import { cleanupAuthentication } from "../modules/auth/maintenance.js";

try {
  const result = await cleanupAuthentication();
  console.log("Authentication maintenance completed", result);
} catch {
  console.error("Authentication maintenance failed");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
