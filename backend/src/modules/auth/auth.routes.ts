import { Router, type RequestHandler } from "express";
import { createAuthRateLimiters } from "../../middleware/rateLimiter.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";

export function createAuthRouter(
  handlers: {
    register: RequestHandler;
    login: RequestHandler;
    authenticate: RequestHandler;
    me: RequestHandler;
    logout: RequestHandler;
  },
  limiters = createAuthRateLimiters()
) {
  const router = Router();

  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.use(trustedOrigin());
  router.get("/me", handlers.authenticate, handlers.me);
  router.post("/logout", handlers.logout);
  router.post("/register", limiters.registration, handlers.register);
  router.post("/login", limiters.login, handlers.login);

  return router;
}
