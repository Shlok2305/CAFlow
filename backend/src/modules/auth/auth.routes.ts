import { Router, type RequestHandler } from "express";
import { createAuthRateLimiters } from "../../middleware/rateLimiter.js";

export function createAuthRouter(
  handlers: { register: RequestHandler; login: RequestHandler },
  limiters = createAuthRateLimiters()
) {
  const router = Router();

  router.post("/register", limiters.registration, handlers.register);
  router.post("/login", limiters.login, handlers.login);

  return router;
}
