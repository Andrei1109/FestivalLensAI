import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/face-scan/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    ];
  },
  reactStrictMode: true,
  // Native image libraries must not be bundled.
  serverExternalPackages: ["sharp", "pino"],
};

export default nextConfig;
