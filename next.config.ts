import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // litmus is a git dependency of TypeScript sources; compile it with the app.
  transpilePackages: ["litmus"],
  // Native module; keep it out of the server bundle.
  serverExternalPackages: ["better-sqlite3"],
  agentRules: false,
};

export default nextConfig;
