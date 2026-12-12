import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Backend-only at this stage: no pages, only route handlers under src/app/api.
  poweredByHeader: false,
  reactStrictMode: true,
  // Native image libraries must not be bundled.
  serverExternalPackages: ["sharp", "pino"],
};

export default nextConfig;
