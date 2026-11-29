import express from "express";
import cors from "cors";
import prisma from "./lib/prisma.js";
import * as authController from "./modules/auth/auth.controller.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  // Middleware
  app.use(
    cors({
      origin: process.env.FRONTEND_URL || "http://localhost:3000",
      credentials: true,
    })
  );
  app.use(express.json());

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

  // Authentication routes
  app.use("/api/v1/auth", createAuthRouter(authController));

  // 404 handler for unmatched routes
  app.use(notFoundHandler);

  // Centralized error-handling middleware
  app.use(errorHandler);
  return app;
}
