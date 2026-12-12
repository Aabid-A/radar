import type { NextConfig } from "next";

// `npm run radar` and the autopilot build next to the running site, in a folder of their own (src/local/site-build.ts). Next
// adds a new build folder to the tsconfig it uses, so those builds use a copy: an edited tsconfig.json would stop the pull.
const buildDir = process.env.RADAR_BUILD_DIR;

const nextConfig: NextConfig = buildDir ? { distDir: buildDir, typescript: { tsconfigPath: ".radar/tsconfig.json" } } : {};

export default nextConfig;
