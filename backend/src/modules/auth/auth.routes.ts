import { Router, type RequestHandler } from "express";
import { createAuthRateLimiters } from "../../middleware/rateLimiter.js";
import { trustedOrigin } from "../../middleware/trustedOrigin.js";

export function createAuthRouter(
  handlers: {
    register: RequestHandler;
    login: RequestHandler;
    authenticate: RequestHandler;
    me: RequestHandler;
    updateProfile: RequestHandler;
    logout: RequestHandler;
    resendVerification: RequestHandler;
    forgotPassword: RequestHandler;
    verifyEmail: RequestHandler;
    resetPassword: RequestHandler;
    changePassword: RequestHandler;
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
  router.patch("/me", handlers.authenticate, limiters.account, handlers.updateProfile);
  router.post("/logout", handlers.logout);
  router.post("/register", limiters.registration, handlers.register);
  router.post("/login", limiters.login, handlers.login);
  router.post("/resend-verification", limiters.account, handlers.resendVerification);
  router.post("/forgot-password", limiters.account, handlers.forgotPassword);
  router.post("/verify-email", limiters.account, handlers.verifyEmail);
  router.post("/reset-password", limiters.account, handlers.resetPassword);
  router.post("/change-password", handlers.authenticate, limiters.account, handlers.changePassword);

  return router;
}
