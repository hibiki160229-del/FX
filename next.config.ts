import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // web-push uses Node crypto; keep it out of the webpack graph.
  // PGlite must stay external or local DB queries fail when DATABASE_URL is unset.
  serverExternalPackages: ["web-push", "pg", "@electric-sql/pglite"],
  webpack: (config) => {
    // cursor/identity.ts imports ./identity.dev.js; the sibling on disk is .ts.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
  experimental: {
    // Put compiled CSS in the HTML. The private apps gate can answer
    // /_next/static CSS requests with HTML (or a cross-origin redirect),
    // and the browser then drops the stylesheet. Inlined styles still apply.
    inlineCss: true,
  },
  async headers() {
    // Desk sync APIs must never be CDN/browser cached empty after keepalive writes.
    const noStore = [
      {
        key: "Cache-Control",
        value: "no-store, no-cache, must-revalidate",
      },
      { key: "Pragma", value: "no-cache" },
    ];
    return [
      { source: "/api/signals/recent", headers: noStore },
      { source: "/api/signals/notice", headers: noStore },
      { source: "/api/pnl/fixed", headers: noStore },
      { source: "/sw.js", headers: noStore },
    ];
  },
};

export default nextConfig;
