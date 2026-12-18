import type { NextConfig } from "next";

// Static export: the app is a client-side, offline-first PWA, so there is no server to run.
// EXP_STUB=1 builds a test copy (out-test/) whose Supabase client is a local fake; never deploy that build.
const stub = process.env.EXP_STUB === "1";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  // local test sites of Production Data Entry (src/lib/prod/sites.js): always inlined, empty unless a test build sets it
  env: { NEXT_PUBLIC_PROD_LOCAL_SITES: process.env.NEXT_PUBLIC_PROD_LOCAL_SITES ?? "" },
  // no AGENTS.md: `next dev` would otherwise write and re-add one
  agentRules: false,
  ...(stub ? { distDir: "out-test" } : {}),
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
    ...(stub ? { resolveAlias: { "@supabase/supabase-js": "./tests/stub_supabase.mjs" } } : {}),
  },
};

export default nextConfig;
