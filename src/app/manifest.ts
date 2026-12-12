import type { MetadataRoute } from "next";
import { themeColor } from "./theme-color";

export default function manifest(): MetadataRoute.Manifest {
  const color = themeColor();
  return {
    name: "Radar",
    short_name: "Radar",
    description: "A weekly research briefing for builders.",
    start_url: "/",
    display: "standalone",
    background_color: color,
    theme_color: color,
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
