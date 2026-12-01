import type { NextConfig } from "next";

const upstream = process.env.API_UPSTREAM_ORIGIN;
if (process.env.VERCEL && (process.env.NEXT_PUBLIC_API_URL !== "/api/v1" || !upstream)) {
  throw new Error("Vercel requires same-origin API URL and configured API upstream.");
}
if (upstream) {
  const url = new URL(upstream);
  if ((process.env.VERCEL && url.protocol !== "https:") ||
      !["https:", "http:"].includes(url.protocol) || upstream !== url.origin) {
    throw new Error("API_UPSTREAM_ORIGIN must be an exact HTTPS origin on Vercel.");
  }
}

const nextConfig: NextConfig = {
  async headers() { return [
    { source: "/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    { source: "/api/v1/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
  ]; },
  async rewrites() {
    return upstream ? [{ source: "/api/v1/:path*", destination: `${upstream}/api/v1/:path*` }] : [];
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
