import type { NextConfig } from "next";

// `npm run radar` and the autopilot build next to the running site, in a folder of their own (src/local/site-build.ts). Next
// adds a new build folder to the tsconfig it uses, so those builds use a copy: an edited tsconfig.json would stop the pull.
const buildDir = process.env.RADAR_BUILD_DIR;

// PDF.js reads papers' text on the server for breakdowns (ADR 0014); left unbundled, so it finds its own worker file.
const shared: NextConfig = { serverExternalPackages: ["pdfjs-dist"] };

const nextConfig: NextConfig = buildDir ? { ...shared, distDir: buildDir, typescript: { tsconfigPath: ".radar/tsconfig.json" } } : shared;

export default nextConfig;
