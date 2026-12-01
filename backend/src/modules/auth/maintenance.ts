import prisma from "../../lib/prisma.js";

// The transaction lock makes overlapping scheduled runs a no-op on other instances.
export async function cleanupAuthentication(now = new Date()) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(728146) AS acquired`;
    if (!rows[0]?.acquired) return { skipped: true, sessions: 0, tokens: 0, invitations: 0 };
    const sessions = await tx.session.deleteMany({ where: { OR: [
      { expiresAt: { lte: now } }, { revokedAt: { not: null } },
    ] } });
    const tokens = await tx.accountActionToken.deleteMany({ where: { expiresAt: { lte: now } } });
    const invitations = await tx.businessInvitation.deleteMany({ where: { expiresAt: { lte: now } } });
    return { skipped: false, sessions: sessions.count, tokens: tokens.count, invitations: invitations.count };
  });
}
