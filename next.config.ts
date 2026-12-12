import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return ["/ui/:path*", "/fonts/:path*"].map((source) => ({
      source,
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }));
  },
  poweredByHeader: false,
  reactStrictMode: true,
  // Native image libraries must not be bundled.
  serverExternalPackages: ["sharp", "pino"],
};

export default nextConfig;
