import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The public board shows no owner data, so there is nothing user specific to
  // leak through the CDN. Everything else sits behind auth and is rendered
  // client side from Convex.
  poweredByHeader: false,
};

export default nextConfig;
