import type { RequestHandler } from "express";
import { randomUUID } from "node:crypto";

declare global { namespace Express { interface Request { requestId?: string } } }
export const requestId: RequestHandler = (req, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-ID", req.requestId);
  next();
};
