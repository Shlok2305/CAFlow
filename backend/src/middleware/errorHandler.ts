import { STATUS_CODES } from "node:http";
import type { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";

// AppError messages for expected client failures must be safe public literals.
export class AppError extends Error {
  constructor(message: string, public readonly statusCode = 500) {
    super(message);
  }
}

export const notFoundHandler = (_req: Request, res: Response): void => {
  res.status(404).json({ success: false, message: "Route not found" });
};

function errorStatus(error: unknown): number {
  if (typeof error !== "object" || error === null) return 500;
  const candidate = "statusCode" in error ? error.statusCode
    : "status" in error ? error.status : undefined;
  return typeof candidate === "number" && Number.isInteger(candidate)
    && candidate >= 400 && candidate <= 599 && STATUS_CODES[candidate]
    ? candidate : 500;
}

export function errorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(new Error("Response already started"));
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: err.issues.map(issue => ({ field: issue.path.join("."), message: issue.message })),
    });
    return;
  }

  const status = errorStatus(err);
  // Route patterns are authored by the application. URLs, headers and exception
  // text can all contain credentials, even for ordinary parser errors.
  const route: unknown = req.route?.path;
  console.error("API request failed", {
    status, method: req.method, route: typeof route === "string" ? route : "unmatched", requestId: req.requestId,
  });
  const message = status >= 500 ? "Internal server error"
    : err instanceof AppError ? err.message : STATUS_CODES[status];
  res.status(status).json({ success: false, message });
}
