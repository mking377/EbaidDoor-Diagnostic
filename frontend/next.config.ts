import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.E2E_BUILD === "1" ? ".next-e2e" : ".next",

  allowedDevOrigins: ["127.0.0.1", "localhost"],

  async rewrites() {
    return [
      {
        source: "/backend-api/:path*",
        destination: `${process.env.BACKEND_URL || "https://ebaiddor-worker.ebaiddoor.workers.dev"}/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

if (process.env.NODE_ENV === "development") {
  import("@opennextjs/cloudflare").then(m => m.initOpenNextCloudflareForDev());
}
