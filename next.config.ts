import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // web-push uses Node crypto; keep it out of the webpack graph.
  // PGlite must stay external or local DB queries fail when DATABASE_URL is unset.
  serverExternalPackages: ["web-push", "pg", "@electric-sql/pglite"],
};

export default nextConfig;
