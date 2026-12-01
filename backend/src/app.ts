import express from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import helmet from "helmet";
import { requestId } from "./middleware/requestId.js";
import { rateLimit } from "express-rate-limit";
import { connectRateStore, rateStore, rateStoreReady } from "./security/production.js";
import { createAuditRouter } from "./modules/audit/audit.routes.js";
import cors from "cors";
import { authenticate } from "./middleware/authenticate.js";
import { frontendOrigin } from "./middleware/trustedOrigin.js";
import prisma from "./lib/prisma.js";
import * as authController from "./modules/auth/auth.controller.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createBusinessRouter } from "./modules/business/business.routes.js";
import { createTeamRouter, createInvitationRouter } from "./modules/business/team.routes.js";
import { createCatalogueRouter } from "./modules/catalogue/catalogue.routes.js";
import { createContactsRouter } from "./modules/commerce/contacts.routes.js";
import { createDocumentsRouter } from "./modules/commerce/documents.routes.js";
import { createExpensesRouter } from "./modules/expenses/expenses.routes.js";
import { createPaymentsRouter } from "./modules/commerce/payments.routes.js";
import { createReportsRouter } from "./modules/commerce/reports.routes.js";
import { createComplianceRouter } from "./modules/compliance/compliance.routes.js";
import { createAssistantRouter } from "./modules/assistant/assistant.routes.js";
import { cleanupAuthentication } from "./modules/auth/maintenance.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();
  if (process.env.TRUST_PROXY_HOPS) app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));
  app.use(helmet());
  app.use(requestId);
  app.use("/api/v1", async (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (process.env.NODE_ENV === "production" && !rateStoreReady()) {
      try { await connectRateStore(); } catch {
        res.status(503).json({ success: false, message: "Service temporarily unavailable" });
        return;
      }
    }
    next();
  });

  // Middleware
  app.use(
    cors({
      origin: frontendOrigin(),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "128kb" }));
  app.use("/api/v1/invitations", rateLimit({ windowMs: 15 * 60_000, limit: 20, store: rateStore("invitations"), standardHeaders: "draft-7", legacyHeaders: false }));
  app.use("/api/v1/businesses/:businessId/assistant", rateLimit({ windowMs: 60_000, limit: 20, store: rateStore("assistant"), standardHeaders: "draft-7", legacyHeaders: false }));

  // Health check endpoint
  app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
      success: true,
      message: "CAFlow backend is running!",
    });
  });

  // Health check endpoint Postgres
  app.get("/api/v1/db-health", async (req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;

      res.status(200).json({
        success: true,
        message: "PostgreSQL connected through Prisma!",
      });
    } catch {
      console.error("Database health check failed", { operation: "db-health", status: 500 });

      res.status(500).json({
        success: false,
        message: "Database connection failed!",
      });
    }
  });

  app.get("/api/v1/internal/auth-cleanup", async (req, res, next) => {
    const secret = process.env.CRON_SECRET;
    const supplied = req.get("Authorization");
    if (!secret || !supplied?.startsWith("Bearer ")) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }
    const expectedHash = createHash("sha256").update(secret).digest();
    const suppliedHash = createHash("sha256").update(supplied.slice(7)).digest();
    if (!timingSafeEqual(expectedHash, suppliedHash)) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }
    try {
      const result = await cleanupAuthentication();
      res.json({ success: true, data: result });
    } catch (error) { next(error); }
  });

  // Authentication routes
  app.use("/api/v1/auth", createAuthRouter({ ...authController, authenticate }));
  app.use("/api/v1/invitations", createInvitationRouter());
  app.use("/api/v1/businesses", createTeamRouter());
  app.use("/api/v1/businesses", createAuditRouter());
  app.use("/api/v1/businesses", createCatalogueRouter());
  app.use("/api/v1/businesses", createContactsRouter(), createDocumentsRouter());
  app.use("/api/v1/businesses", createExpensesRouter());
  app.use("/api/v1/businesses", createPaymentsRouter());
  app.use("/api/v1/businesses", createReportsRouter());
  app.use("/api/v1/businesses", createComplianceRouter());
  app.use("/api/v1/businesses", createAssistantRouter());
  app.use("/api/v1/businesses", createBusinessRouter());

  // 404 handler for unmatched routes
  app.use(notFoundHandler);

  // Centralized error-handling middleware
  app.use(errorHandler);
  return app;
}
