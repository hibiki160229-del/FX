import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // web-push uses Node crypto; keep it out of the webpack graph.
  // PGlite must stay external or local DB queries fail when DATABASE_URL is unset.
  serverExternalPackages: ["web-push", "pg", "@electric-sql/pglite"],
  experimental: {
    // Put compiled CSS in the HTML. The private apps gate can answer
    // /_next/static CSS requests with HTML (or a cross-origin redirect),
    // and the browser then drops the stylesheet. Inlined styles still apply.
    inlineCss: true,
  },
};

export default nextConfig;
