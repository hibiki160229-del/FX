import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-host (Fly/Docker) — minimal Node server image
  output: "standalone",
  // web-push uses Node crypto; keep it out of the webpack graph
  serverExternalPackages: ["web-push"],
};

export default nextConfig;
