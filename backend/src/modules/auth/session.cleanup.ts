import prisma from "../../lib/prisma.js";

export function cleanupSessions(now = new Date(), userIds?: string[]) {
  return prisma.session.deleteMany({
    where: {
      userId: userIds ? { in: userIds } : undefined,
      OR: [{ expiresAt: { lte: now } }, { revokedAt: { not: null } }],
    },
  });
}
