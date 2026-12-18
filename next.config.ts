import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_LOCAL_DIST_DIR || ".next",
  reactCompiler: true,
  images: {
  },
};

export default nextConfig;
