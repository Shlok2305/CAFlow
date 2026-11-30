import type { RequestHandler } from "express";

export function frontendOrigin(): string {
  const configured = process.env.FRONTEND_URL ?? "http://localhost:3000";
  let url: URL;
  try { url = new URL(configured); } catch { throw new Error("Invalid FRONTEND_URL origin"); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
    || ![url.origin, url.origin + "/"].includes(configured)) {
    throw new Error("FRONTEND_URL must be an exact HTTP or HTTPS origin");
  }
  return url.origin;
}

export function trustedOrigin(expected = frontendOrigin()): RequestHandler {
  return (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
    let source = req.get("Origin");
    if (source === undefined) {
      try { source = new URL(req.get("Referer") ?? "").origin; } catch { source = undefined; }
    }
    if (source === expected) return next();
    res.status(403).json({ success: false, message: "Trusted request origin required" });
  };
}
