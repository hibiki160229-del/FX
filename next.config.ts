import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // web-push uses Node crypto; keep it out of the webpack graph
  serverExternalPackages: ["web-push"],
};

export default nextConfig;
