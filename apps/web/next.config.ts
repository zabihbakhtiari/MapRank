import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:4317";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // a competitor audit reads the other site first, which can take longer than the 30 second default
  experimental: { proxyTimeout: 120_000 },
  devIndicators: { position: "bottom-right" },
  // The browser only talks to this app; /api is passed on to the Node server.
  rewrites: async () => [{ source: "/api/:path*", destination: `${API_URL}/:path*` }],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        // reset links carry a token in the address, which must not leak to other sites
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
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
