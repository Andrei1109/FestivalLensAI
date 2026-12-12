import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Native image libraries must not be bundled.
  serverExternalPackages: ["sharp", "pino"],
};

export default nextConfig;
